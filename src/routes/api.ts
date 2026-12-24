import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  AuthError,
  createEvalUser,
  login,
  signup,
  userFromBearer,
} from '../auth.js';
import { AppError } from '../errors.js';
import { getDb, getUserById } from '../db.js';
import {
  addToCart,
  cancelOrder,
  clearCart,
  getCart,
  getMenu,
  listOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  usualFor,
  type MenuFilters,
  type SearchFilters,
} from '../domain/commerce.js';
import {
  addGroupItem,
  cancelGroupOrder,
  createGroup,
  getGroupMenu,
  getGroupView,
  joinGroup,
  placeGroupOrder,
  previewGroupOrder,
  updateGroupItem,
  type GroupActorOptions,
} from '../domain/groups.js';
import {
  getSuggestions,
  MEAL_SLOTS,
  WEATHER_HINTS,
  type MealSlot,
  type WeatherHint,
} from '../domain/suggest.js';
import { ALLERGENS, CITIES, DIETS, type Allergen, type Diet, type User } from '../types.js';
import { cityInfo } from '../util.js';
import { transcribeWithGroq, voiceConfigured } from '../domain/voice.js';

interface AuthedRequest extends Request {
  user?: User;
}

function requireUser(req: AuthedRequest, res: Response, next: NextFunction): void {
  const user = userFromBearer(req.headers.authorization);
  if (!user) {
    res.status(401).json({ error: 'unauthorized', message: 'A valid Twiggy bearer token is required.' });
    return;
  }
  req.user = user;
  next();
}

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(200),
  name: z.string().trim().min(1).max(80),
  city: z.string().trim().min(2),
  diet: z.enum(DIETS as [string, ...string[]]).default('veg'),
  allergens: z.array(z.enum(ALLERGENS)).default([]),
  budget: z.number().int().min(50).max(100000).default(500),
  address_line: z.string().trim().min(3).max(200).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const evalTokenSchema = z.object({
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  city: z.string().optional(),
  budget: z.number().optional(),
});

const updateMeSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  city: z.string().trim().min(2).optional(),
  diet: z.enum(DIETS as [string, ...string[]]).optional(),
  allergens: z.array(z.enum(ALLERGENS)).optional(),
  budget: z.number().int().min(50).max(100000).optional(),
  address_label: z.string().trim().min(1).max(40).optional(),
  address_line: z.string().trim().min(3).max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

const bit = z.enum(['0', '1']);

const restaurantQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  cuisine: z.string().trim().max(40).optional(),
  veg: bit.optional(),
  jain: bit.optional(),
  max_price: z.coerce.number().int().min(0).max(100000).optional(),
  max_eta_minutes: z.coerce.number().int().min(1).max(600).optional(),
  min_rating: z.coerce.number().min(0).max(5).optional(),
  open_now: bit.optional(),
  spice_min: z.coerce.number().int().min(0).max(5).optional(),
  limit: z.coerce.number().int().min(1).max(25).optional(),
});

const menuQuerySchema = z.object({
  veg_only: bit.optional(),
  jain_only: bit.optional(),
  safe_only: bit.optional(),
  max_price: z.coerce.number().int().min(0).max(100000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const addToCartSchema = z.object({
  dish_id: z.string().trim().min(1).max(20),
  quantity: z.number().int().min(1).max(50).default(1),
});

const placeOrderSchema = z.object({
  confirmation_id: z.string().trim().min(3).max(120),
  confirm_above_2000: z.boolean().default(false),
});

// Raw audio clip from MediaRecorder, sent as audio/* (or octet-stream fallback).
const voiceRawBody = express.raw({
  type: ['audio/*', 'application/octet-stream'],
  limit: '8mb',
});

// ---- Group orders (shared link) ----
const groupCreateSchema = z.object({
  restaurant_id: z.string().trim().min(1).max(20),
});

const groupJoinSchema = z.object({
  name: z.string().trim().min(1).max(40),
  diet: z.enum(DIETS as [string, ...string[]]).optional(),
  allergens: z.array(z.enum(ALLERGENS)).max(ALLERGENS.length).optional(),
});

const groupAddItemSchema = z.object({
  dish_id: z.string().trim().min(1).max(20),
  quantity: z.number().int().min(1).max(50).default(1),
});

const groupUpdateItemSchema = z.object({
  quantity: z.number().int().min(0).max(50),
});

const groupPlaceSchema = placeOrderSchema;

function groupActorFromRequest(req: Request): GroupActorOptions {
  const memberToken = req.header('x-group-member-token')?.trim() || null;
  return {
    hostUser: userFromBearer(req.headers.authorization),
    memberToken,
  };
}

// ---- Time-of-day / weather suggestions ----
const suggestionsQuerySchema = z.object({
  occasion: z.enum(MEAL_SLOTS as [MealSlot, ...MealSlot[]]).optional(),
  weather_hint: z.enum(WEATHER_HINTS as [WeatherHint, ...WeatherHint[]]).optional(),
  budget: z.coerce.number().min(30).max(100000).optional(),
  at: z.string().datetime({ offset: true }).optional(),
});

function publicUser(user: User) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    city: user.city,
    diet: user.diet,
    allergens: user.allergens,
    budget: user.budget,
    address_label: user.addressLabel,
    address_line: user.addressLine,
    lat: user.lat,
    lng: user.lng,
  };
}

export function mountApi(app: Express): void {
  app.get('/api/health', (_req, res) => {
    const row = getDb().prepare('SELECT COUNT(*) AS n FROM restaurants').get() as { n: number };
    res.json({ ok: true, restaurants: row.n, service: 'twiggy-genie', version: '1.0.0' });
  });

  app.get('/api/meta', (_req, res) => {
    res.json({
      cities: Object.values(CITIES).map((c) => ({ name: c.name, address: c.addressLine })),
      diets: DIETS,
      allergens: ALLERGENS,
    });
  });

  app.post('/api/auth/signup', (req, res, next) => {
    try {
      const body = signupSchema.parse(req.body);
      const result = signup({
        email: body.email,
        password: body.password,
        name: body.name,
        city: body.city,
        diet: body.diet as Diet,
        allergens: body.allergens as Allergen[],
        budget: body.budget,
        addressLine: body.address_line,
      });
      res.status(201).json({ token: result.token, user: publicUser(result.user) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/login', (req, res, next) => {
    try {
      const body = loginSchema.parse(req.body);
      const result = login(body.email, body.password);
      res.json({ token: result.token, user: publicUser(result.user) });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/me', requireUser, (req: AuthedRequest, res) => {
    const user = req.user!;
    res.json({ user: publicUser(user), usual: usualFor(user) });
  });

  app.patch('/api/me', requireUser, (req: AuthedRequest, res, next) => {
    try {
      const user = req.user!;
      const body = updateMeSchema.parse(req.body);
      const hub = cityInfo(body.city ?? user.city);
      const cityChanged = body.city !== undefined && body.city !== user.city;
      const next_ = {
        name: body.name ?? user.name,
        city: cityChanged ? hub.name : user.city,
        diet: (body.diet as Diet | undefined) ?? user.diet,
        allergens: (body.allergens as Allergen[] | undefined) ?? user.allergens,
        budget: body.budget ?? user.budget,
        address_label: body.address_label ?? user.addressLabel,
        address_line: cityChanged ? hub.addressLine : body.address_line ?? user.addressLine,
        lat: body.lat ?? (cityChanged ? hub.lat : user.lat),
        lng: body.lng ?? (cityChanged ? hub.lng : user.lng),
      };
      getDb()
        .prepare(
          `UPDATE users SET name=?, city=?, diet=?, allergens=?, budget=?, address_label=?, address_line=?, lat=?, lng=? WHERE id=?`,
        )
        .run(
          next_.name,
          next_.city,
          next_.diet,
          JSON.stringify(next_.allergens),
          next_.budget,
          next_.address_label,
          next_.address_line,
          next_.lat,
          next_.lng,
          user.id,
        );
      const fresh = getUserById(user.id)!;
      res.json({ user: publicUser(fresh) });
    } catch (err) {
      next(err);
    }
  });

  // Contract endpoint for automated tests: fresh user per call, returns a bearer token.
  app.post('/api/eval/token', (req, res, next) => {
    try {
      const profile = evalTokenSchema.parse(req.body ?? {});
      const result = createEvalUser(profile);
      res.status(201).json({
        token: result.token,
        user_id: result.userId,
        profile: publicUser(result.user),
      });
    } catch (err) {
      next(err);
    }
  });

  // ---- Discover: the same search/menu use cases as the MCP tools, over REST ----
  app.get('/api/restaurants', requireUser, (req: AuthedRequest, res, next) => {
    try {
      const q = restaurantQuerySchema.parse(req.query);
      const filters: SearchFilters = {
        query: q.q || undefined,
        cuisine: q.cuisine || undefined,
        veg: q.veg === '1' ? true : undefined,
        jain: q.jain === '1' ? true : undefined,
        max_price: q.max_price,
        max_eta_minutes: q.max_eta_minutes,
        min_rating: q.min_rating,
        open_now: q.open_now === '0' ? false : true,
        spice_min: q.spice_min,
        limit: q.limit ?? 24,
      };
      res.json(searchRestaurants(req.user!, filters));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/restaurants/:id/menu', requireUser, (req: AuthedRequest, res, next) => {
    try {
      const q = menuQuerySchema.parse(req.query);
      const filters: MenuFilters = {
        veg_only: q.veg_only === '1' ? true : undefined,
        jain_only: q.jain_only === '1' ? true : undefined,
        safe_only: q.safe_only === '1' ? true : undefined,
        max_price: q.max_price,
        limit: q.limit,
      };
      res.json(getMenu(req.user!, req.params.id, filters));
    } catch (err) {
      next(err);
    }
  });

  // ---- Voice input: Groq Whisper transcription (key stays server-side) ----
  app.post('/api/voice/transcribe', requireUser, voiceRawBody, async (req, res, next) => {
    try {
      if (!voiceConfigured()) {
        throw new AppError(
          'VOICE_NOT_CONFIGURED',
          'Voice input isn’t configured on this server yet. Add GROQ_API_KEY to enable it.',
          503,
        );
      }
      const mimeType = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
      if (mimeType !== 'application/octet-stream' && !mimeType.startsWith('audio/')) {
        throw new AppError('UNSUPPORTED_MEDIA_TYPE', 'Upload an audio clip to transcribe.', 415);
      }
      const audio = Buffer.isBuffer(req.body) ? req.body : null;
      if (!audio || audio.length === 0) {
        throw new AppError('VOICE_EMPTY', 'No voice recording was received — please try again.', 400);
      }
      if (audio.length < 128) {
        throw new AppError('VOICE_TOO_SHORT', 'That recording was too short — tap the mic and speak.', 422);
      }
      const result = await transcribeWithGroq(audio, mimeType);
      res.json({ ok: true, text: result.text, model: result.model });
    } catch (err) {
      next(err);
    }
  });

  // ---- Cart + direct checkout (same service-layer guardrails as MCP) ----
  app.post('/api/cart/items', requireUser, (req: AuthedRequest, res, next) => {
    try {
      const body = addToCartSchema.parse(req.body ?? {});
      res.status(201).json({ ok: true, ...addToCart(req.user!, body.dish_id, body.quantity) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/cart/preview', requireUser, (req: AuthedRequest, res, next) => {
    try {
      res.json(previewOrder(req.user!));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/orders', requireUser, (req: AuthedRequest, res, next) => {
    try {
      const body = placeOrderSchema.parse(req.body ?? {});
      res.status(201).json(placeOrder(req.user!, body.confirmation_id, body.confirm_above_2000));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/cart', requireUser, (req: AuthedRequest, res) => {
    res.json({ cart: getCart(req.user!) });
  });

  app.patch('/api/cart/items/:dishId', requireUser, (req: AuthedRequest, res) => {
    const quantity = Number((req.body as { quantity?: unknown })?.quantity);
    if (!Number.isFinite(quantity)) {
      res.status(400).json({ error: 'invalid_quantity', message: 'quantity must be a number.' });
      return;
    }
    const cart = updateCartItem(req.user!, req.params.dishId, quantity);
    res.json({ cart });
  });

  app.delete('/api/cart', requireUser, (req: AuthedRequest, res) => {
    res.json({ cart: clearCart(req.user!) });
  });

  app.get('/api/orders', requireUser, (req: AuthedRequest, res) => {
    res.json({ orders: listOrders(req.user!) });
  });

  app.get('/api/orders/:id', requireUser, (req: AuthedRequest, res, next) => {
    try {
      res.json({ order: trackOrder(req.user!, req.params.id) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/orders/:id/cancel', requireUser, (req: AuthedRequest, res, next) => {
    try {
      const reason = (req.body as { reason?: string } | undefined)?.reason;
      res.json(cancelOrder(req.user!, req.params.id, reason));
    } catch (err) {
      next(err);
    }
  });

  // Server-Sent Events: pushes order status changes into the Genie chat live.
  app.get('/api/orders/:id/stream', requireUser, (req: AuthedRequest, res) => {
    const user = req.user!;
    const orderIdValue = req.params.id;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    let lastStatus = '';
    let closed = false;
    const send = (payload: unknown) => {
      if (!closed) res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };
    const finish = () => {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      res.end();
    };
    const tick = () => {
      try {
        const order = trackOrder(user, orderIdValue);
        if (order.status !== lastStatus) {
          lastStatus = order.status;
          send({ type: 'order', order });
        }
        if (order.status === 'DELIVERED' || order.status === 'CANCELLED') finish();
      } catch (err) {
        send({ type: 'error', message: err instanceof Error ? err.message : 'Order not found' });
        finish();
      }
    };
    const timer = setInterval(tick, 1000);
    req.on('close', () => {
      closed = true;
      clearInterval(timer);
    });
    tick();
  });

  // ---- Bonus: weather + time-of-day suggestions (same guardrails as search) ----
  app.get('/api/suggestions', requireUser, async (req: AuthedRequest, res, next) => {
    try {
      const q = suggestionsQuerySchema.parse(req.query);
      const at = q.at ? new Date(q.at) : undefined;
      if (at && Number.isNaN(at.getTime())) {
        throw new AppError('VALIDATION_ERROR', 'at must be an ISO-8601 date-time.', 400);
      }
      const result = await getSuggestions(req.user!, {
        now: at,
        occasion: q.occasion,
        weather_hint: q.weather_hint,
        budget: q.budget,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // ---- Bonus: group orders via shared link ----
  app.post('/api/groups', requireUser, (req: AuthedRequest, res, next) => {
    try {
      const body = groupCreateSchema.parse(req.body ?? {});
      const result = createGroup(req.user!, body.restaurant_id);
      res.status(201).json({
        ...result,
        code: result.group.code,
        share_path: result.group.share_path,
        viewer: {
          member_id: result.group.members.find((m) => m.is_host)?.id ?? '',
          name: req.user!.name,
          diet: req.user!.diet,
          allergens: req.user!.allergens,
          is_host: true,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/groups/:code', (req, res, next) => {
    try {
      res.json(getGroupView(req.params.code, groupActorFromRequest(req)));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/groups/:code/menu', (req, res, next) => {
    try {
      res.json(getGroupMenu(req.params.code, groupActorFromRequest(req)));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/groups/:code/join', (req, res, next) => {
    try {
      const body = groupJoinSchema.parse(req.body ?? {});
      const memberToken = req.header('x-group-member-token')?.trim() || null;
      const result = joinGroup(
        req.params.code,
        {
          name: body.name,
          diet: body.diet,
          allergens: body.allergens,
        },
        memberToken,
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/groups/:code/items', (req, res, next) => {
    try {
      const body = groupAddItemSchema.parse(req.body ?? {});
      const result = addGroupItem(
        req.params.code,
        groupActorFromRequest(req),
        body.dish_id,
        body.quantity,
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/groups/:code/items/:itemId', (req, res, next) => {
    try {
      const body = groupUpdateItemSchema.parse(req.body ?? {});
      const result = updateGroupItem(
        req.params.code,
        groupActorFromRequest(req),
        req.params.itemId,
        body.quantity,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/groups/:code/preview', (req: AuthedRequest, res, next) => {
    try {
      const host = userFromBearer(req.headers.authorization);
      res.json(previewGroupOrder(host, req.params.code));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/groups/:code/place', (req: AuthedRequest, res, next) => {
    try {
      const body = groupPlaceSchema.parse(req.body ?? {});
      const host = userFromBearer(req.headers.authorization);
      res.status(201).json(
        placeGroupOrder(host, req.params.code, body.confirmation_id, body.confirm_above_2000),
      );
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/groups/:code/cancel', (req: AuthedRequest, res, next) => {
    try {
      const host = userFromBearer(req.headers.authorization);
      res.json(cancelGroupOrder(host, req.params.code));
    } catch (err) {
      next(err);
    }
  });

  // Central error handler.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.status).json({ error: err.code, message: err.message, details: err.details });
      return;
    }
    if (err instanceof AuthError) {
      res.status(err.code === 'INVALID_CREDENTIALS' ? 401 : 400).json({ error: err.code, message: err.message });
      return;
    }
    if (err instanceof z.ZodError) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      });
      return;
    }
    const status = (err as { status?: unknown } | null)?.status;
    if (status === 413) {
      res.status(413).json({
        error: 'PAYLOAD_TOO_LARGE',
        message: 'That voice clip is too long — keep recordings under 30 seconds.',
      });
      return;
    }
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: 'INTERNAL_ERROR', message });
  });
}
