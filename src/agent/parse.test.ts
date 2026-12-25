import { describe, expect, it } from 'vitest';
import { parseRequest } from './parse.js';

const DISH_NAMES = [
  'Mysore Masala Dosa',
  'Paneer Biryani',
  'Chicken Biryani',
  'Hyderabadi Chicken Biryani',
  'Prawn Curry',
  'Egg Fried Rice',
  'Peanut Chikki',
  'Kadai Paneer',
];

const parse = (text: string) => parseRequest(text, DISH_NAMES);

describe('parseRequest — the 40 sample intent patterns', () => {
  it('spicy under 300, arrives in 30 minutes, no peanuts, vegetarian', () => {
    const p = parse('order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian');
    expect(p.budget).toBe(300);
    expect(p.maxEta).toBe(30);
    expect(p.spiceMin).toBe(3);
    expect(p.allergens).toEqual(['peanut']);
    expect(p.diet).toBe('veg');
    expect(p.ambiguous).toBe(false);
  });

  it('light jain lunch', () => {
    const p = parse('get me a light jain lunch');
    expect(p.diet).toBe('jain');
    expect(p.light).toBe(true);
    expect(p.spiceMax).toBe(2);
    expect(p.ambiguous).toBe(false);
  });

  it('prawn curry (dish name only, allergy comes from the profile)', () => {
    const p = parse('I want prawn curry');
    expect(p.dishQuery).toBe('prawn curry');
    expect(p.ambiguous).toBe(false);
  });

  it('"something nice" is ambiguous and must trigger a clarifying question', () => {
    const p = parse('something nice');
    expect(p.ambiguous).toBe(true);
    expect(p.dishQuery).toBeNull();
    expect(p.budget).toBeNull();
  });

  it('10 paneer biryanis for the office', () => {
    const p = parse('order 10 paneer biryanis for the office');
    expect(p.quantity).toBe(10);
    expect(p.dishQuery).toBe('paneer biryani');
    // "paneer biryani" is a dish, not a request for the Biryani cuisine category
    expect(p.cuisine).toBeNull();
  });

  it('orders from a named restaurant with a recommendation', () => {
    const p = parse('order from Spice House 7, whatever they recommend');
    expect(p.restaurantQuery).toBe('spice house 7');
    expect(p.wantsRecommendation).toBe(true);
    expect(p.ambiguous).toBe(false);
  });

  it('vegetarian dinner without dairy under 350', () => {
    const p = parse('a vegetarian dinner without dairy under 350');
    expect(p.diet).toBe('veg');
    expect(p.allergens).toEqual(['dairy']);
    expect(p.budget).toBe(350);
    // "dinner" is not a dish, so the planner has to search by constraints
    expect(p.dishQuery).toBeNull();
  });

  it('chicken biryani for two', () => {
    const p = parse('chicken biryani for two');
    expect(p.quantity).toBe(2);
    expect(p.dishQuery).toBe('chicken biryani');
  });

  it('jain food, gluten free', () => {
    const p = parse('jain food, gluten free');
    expect(p.diet).toBe('jain');
    expect(p.allergens).toEqual(['gluten']);
  });

  it('chinese food, allergic to soy', () => {
    const p = parse('chinese food, I am allergic to soy');
    expect(p.cuisine).toBe('Chinese');
    expect(p.allergens).toEqual(['soy']);
  });

  it('"make it two" is a quantity change, not a dish search', () => {
    const p = parse('make it two');
    expect(p.quantityTarget).toBe(2);
    expect(p.dishQuery).toBeNull();
    expect(p.quantity).toBeNull();
    expect(p.ambiguous).toBe(false);
  });

  it('egg fried rice please', () => {
    const p = parse('egg fried rice please');
    expect(p.dishQuery).toBe('egg fried rice');
    // the word "egg" in the dish name must not be read as a diet or allergy
    expect(p.allergens).toEqual([]);
    expect(p.diet).toBeNull();
  });

  it('a dessert under 150', () => {
    const p = parse('a dessert under 150');
    expect(p.category).toBe('dessert');
    expect(p.cuisine).toBe('Desserts');
    expect(p.budget).toBe(150);
    expect(p.dishQuery).toBeNull();
  });
});

describe('parseRequest — confirmations, edits and other intents', () => {
  it.each(['yes', 'Yes!', 'ok', 'confirm', 'place the order', 'go ahead', 'haan', 'karo', 'theek hai'])(
    'treats "%s" as yes',
    (text) => {
      const p = parse(text);
      expect(p.yes).toBe(true);
      expect(p.no).toBe(false);
    },
  );

  it.each(['no', 'nope', 'nahi', 'cancel', 'dont'])('treats "%s" as no', (text) => {
    const p = parse(text);
    expect(p.no).toBe(true);
    expect(p.yes).toBe(false);
  });

  it('does not treat a long sentence starting with "no" as a bare no', () => {
    const p = parse('no peanuts and something spicy under 300 please, I am vegetarian');
    expect(p.no).toBe(false);
    expect(p.allergens).toEqual(['peanut']);
  });

  it('parses a swap with a milder preference', () => {
    const p = parse('swap the paneer for something less spicy');
    expect(p.swap).toEqual({ from: 'paneer', to: null });
    expect(p.spiceMax).toBe(2);
  });

  it('parses a swap with an explicit replacement dish', () => {
    const p = parse('swap the chicken biryani for paneer biryani');
    expect(p.swap?.from).toBe('chicken biryani');
    expect(p.dishQuery).toBe('paneer biryani');
  });

  it('detects usual / track / cancel / clear / greeting', () => {
    expect(parse('my usual').usual).toBe(true);
    expect(parse('same as last time').usual).toBe(true);
    expect(parse('track my order').track).toBe(true);
    expect(parse('where is my order').track).toBe(true);
    expect(parse('cancel my order').cancel).toBe(true);
    expect(parse('clear the cart').clear).toBe(true);
    expect(parse('hi').greet).toBe(true);
    expect(parse('hello there').greet).toBe(true);
  });

  it('parses rupee formats and k-suffix budgets', () => {
    expect(parse('dessert under ₹150').budget).toBe(150);
    expect(parse('dinner under Rs 350').budget).toBe(350);
    expect(parse('dinner under 1.5k').budget).toBe(1500);
    expect(parse('budget of 500').budget).toBe(500);
  });

  it('does not confuse an ETA with a budget', () => {
    const p = parse('arrives in 25 minutes');
    expect(p.maxEta).toBe(25);
    expect(p.budget).toBeNull();
  });

  it('parses spice preferences', () => {
    expect(parse('something spicy').spiceMin).toBe(3);
    expect(parse('something very spicy').spiceMin).toBe(4);
    expect(parse('something less spicy').spiceMax).toBe(2);
    expect(parse('something mild').spiceMax).toBe(2);
    expect(parse('teekha karo').spiceMin).toBe(3);
  });

  it('parses explicit allergen phrasing', () => {
    expect(parse('I am allergic to peanuts').allergens).toEqual(['peanut']);
    expect(parse('allergic to tree nuts').allergens).toEqual(['tree_nut']);
    expect(parse('no dairy please').allergens).toEqual(['dairy']);
    expect(parse('gluten free').allergens).toEqual(['gluten']);
    expect(parse('avoid shellfish').allergens).toEqual(['shellfish']);
    expect(parse('dairy free and egg free').allergens.sort()).toEqual(['dairy', 'egg']);
  });

  it('parses diets', () => {
    expect(parse('pure veg thali').diet).toBe('veg');
    expect(parse('jain thali').diet).toBe('jain');
    expect(parse('eggetarian breakfast').diet).toBe('eggetarian');
    expect(parse('non-veg platter').diet).toBe('nonveg');
  });

  it('detects read-only menu, cart and checkout intents without confusing them with orders', () => {
    const menu1 = parse('Can you give me a menu list so I can see and I can give order?');
    expect(menu1.menu).toBe(true);
    expect(menu1.ambiguous).toBe(false);
    expect(menu1.suggestions).toBe(false);
    expect(menu1.checkout).toBe(false);
    expect(menu1.cartList).toBe(false);

    const menu2 = parse('give list of items');
    expect(menu2.menu).toBe(true);
    expect(menu2.ambiguous).toBe(false);

    expect(parse('show me the menu').menu).toBe(true);
    expect(parse('what do you have under 300').menu).toBe(true);
    expect(parse('show me the menu from Dosa Junction 7').restaurantQuery).toBe('dosa junction 7');
    expect(parse('show me the menu from the menu').restaurantQuery).toBeNull();

    expect(parse('show cart').cartList).toBe(true);
    expect(parse("what's in my cart").cartList).toBe(true);
    expect(parse('list of items in my cart').cartList).toBe(true);
    expect(parse('clear cart').clear).toBe(true);
    expect(parse('clear cart').cartList).toBe(false);
    expect(parse('add paneer to cart').cartList).toBe(false);

    expect(parse('checkout').checkout).toBe(true);
    expect(parse('review my order').checkout).toBe(true);

    // Normal ordering and small talk keep their existing routing.
    expect(parse('chicken biryani for two').menu).toBe(false);
    expect(parse('something nice').ambiguous).toBe(true);
    expect(parse('thanks').menu).toBe(false);
    expect(parse('thanks').cartList).toBe(false);
  });
});
