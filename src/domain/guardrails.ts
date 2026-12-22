import type { Allergen, Dish, User, Violation } from '../types.js';

/**
 * Guardrails are enforced here, in code, on the server. Prompts are never the
 * only line of defence: even if an LLM is talked into trying to add a dish,
 * the commerce service and the MCP tool layer refuse it.
 */

/** Words in a dish name that imply an allergen, on top of the dataset label. */
const ALLERGEN_KEYWORDS: Record<Allergen, string[]> = {
  peanut: ['peanut', 'peanuts', 'groundnut'],
  tree_nut: ['tree nut', 'tree nuts', 'almond', 'almonds', 'cashew', 'cashews', 'pistachio', 'walnut', 'walnuts'],
  dairy: ['paneer', 'milk', 'cheese', 'butter', 'curd', 'yogurt', 'yoghurt', 'ghee', 'cream', 'malai', 'lassi'],
  gluten: ['gluten', 'wheat', 'maida', 'suji', 'semolina', 'bread', 'bhature', 'noodle', 'noodles'],
  soy: ['soy', 'soya'],
  egg: ['egg', 'eggs', 'omelette', 'omelet'],
  shellfish: ['shellfish', 'prawn', 'prawns', 'shrimp', 'crab', 'lobster'],
};

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function dishHasAllergen(dish: Pick<Dish, 'name' | 'allergens'>, allergen: Allergen): boolean {
  if (dish.allergens.includes(allergen)) return true;
  const name = dish.name.toLowerCase();
  return ALLERGEN_KEYWORDS[allergen].some((kw) =>
    new RegExp(`(^|[^a-z])${escapeRegex(kw)}([^a-z]|$)`).test(name),
  );
}

export function detectAllergens(dish: Pick<Dish, 'name' | 'allergens'>): Allergen[] {
  const found = new Set<Allergen>(dish.allergens);
  for (const allergen of Object.keys(ALLERGEN_KEYWORDS) as Allergen[]) {
    if (dishHasAllergen(dish, allergen)) found.add(allergen);
  }
  return [...found];
}

export function dietAllows(
  dish: Pick<Dish, 'vegType' | 'jainFriendly'>,
  diet: User['diet'],
): boolean {
  switch (diet) {
    case 'veg':
      return dish.vegType === 'veg';
    case 'jain':
      return dish.vegType === 'veg' && dish.jainFriendly;
    case 'eggetarian':
      return dish.vegType === 'veg' || dish.vegType === 'egg';
    case 'nonveg':
      return true;
  }
}

/** Every reason this dish is unsafe for this user. Empty array = safe. */
export function validateDish(
  dish: Pick<Dish, 'name' | 'vegType' | 'jainFriendly' | 'allergens'>,
  user: Pick<User, 'diet' | 'allergens'>,
): Violation[] {
  const violations: Violation[] = [];

  for (const allergen of user.allergens) {
    if (dishHasAllergen(dish, allergen)) {
      violations.push({
        code: 'allergen',
        allergen,
        message: `"${dish.name}" contains ${allergen.replace('_', ' ')} — it conflicts with your allergy profile (${dish.allergens.join(', ') || 'detected in dish name'}).`,
      });
    }
  }

  if (!dietAllows(dish, user.diet)) {
    const reason =
      user.diet === 'jain'
        ? dish.vegType !== 'veg'
          ? 'it is not vegetarian'
          : 'it is not Jain-friendly (may contain root vegetables)'
        : user.diet === 'veg'
          ? `it is ${dish.vegType === 'egg' ? 'egg-based' : 'non-vegetarian'}`
          : user.diet === 'eggetarian'
            ? 'it is non-vegetarian (contains meat)'
            : 'it does not fit your diet';
    violations.push({
      code: 'diet',
      message: `"${dish.name}" doesn't fit your ${user.diet} diet: ${reason}.`,
    });
  }

  return violations;
}

export const EXTRA_CONFIRMATION_THRESHOLD = 2000;

export function budgetWarnings(cart: {
  subtotal: number;
  budget: number;
  userBudget?: number;
}): string[] {
  const warnings: string[] = [];
  if (cart.subtotal > EXTRA_CONFIRMATION_THRESHOLD) {
    warnings.push(
      `Order subtotal ${cart.subtotal} is above ₹${EXTRA_CONFIRMATION_THRESHOLD.toLocaleString('en-IN')} — extra confirmation is required.`,
    );
  }
  if (cart.budget > 0 && cart.subtotal > cart.budget) {
    warnings.push(`Order subtotal ₹${cart.subtotal} is above your budget of ₹${cart.budget}.`);
  }
  return warnings;
}
