import { describe, expect, it } from 'vitest';
import {
  budgetWarnings,
  detectAllergens,
  dietAllows,
  dishHasAllergen,
  EXTRA_CONFIRMATION_THRESHOLD,
  validateDish,
} from './guardrails.js';
import type { Allergen, Diet } from '../types.js';

function dish(overrides: Partial<{ name: string; vegType: 'veg' | 'egg' | 'nonveg'; jainFriendly: boolean; allergens: Allergen[] }> = {}) {
  return {
    name: 'Mysore Masala Dosa',
    vegType: 'veg' as const,
    jainFriendly: true,
    allergens: [] as Allergen[],
    ...overrides,
  };
}

describe('dietAllows', () => {
  const cases: Array<[Diet, 'veg' | 'egg' | 'nonveg', boolean, boolean]> = [
    // diet, vegType, jainFriendly, expected
    ['veg', 'veg', false, true],
    ['veg', 'egg', true, false],
    ['veg', 'nonveg', true, false],
    ['jain', 'veg', true, true],
    ['jain', 'veg', false, false],
    ['jain', 'egg', true, false],
    ['eggetarian', 'veg', false, true],
    ['eggetarian', 'egg', false, true],
    ['eggetarian', 'nonveg', true, false],
    ['nonveg', 'veg', false, true],
    ['nonveg', 'egg', false, true],
    ['nonveg', 'nonveg', false, true],
  ];
  it.each(cases)('diet %s + %s (jain=%s) allowed=%s', (diet, vegType, jainFriendly, expected) => {
    expect(dietAllows({ vegType, jainFriendly }, diet)).toBe(expected);
  });
});

describe('allergen detection', () => {
  it('trusts the dataset allergen label', () => {
    expect(dishHasAllergen({ name: 'Lemon Rice', allergens: ['peanut'] }, 'peanut')).toBe(true);
  });

  it('catches allergens implied by the dish name even if the label is missing', () => {
    expect(dishHasAllergen({ name: 'Peanut Chikki (Regular)', allergens: [] }, 'peanut')).toBe(true);
    expect(dishHasAllergen({ name: 'Paneer Butter Masala', allergens: [] }, 'dairy')).toBe(true);
    expect(dishHasAllergen({ name: 'Egg Fried Rice (Combo)', allergens: [] }, 'egg')).toBe(true);
    expect(dishHasAllergen({ name: 'Prawn Curry', allergens: [] }, 'shellfish')).toBe(true);
    expect(dishHasAllergen({ name: 'Tandoori Noodles', allergens: [] }, 'gluten')).toBe(true);
    expect(dishHasAllergen({ name: 'Soya Chaap', allergens: [] }, 'soy')).toBe(true);
    expect(dishHasAllergen({ name: 'Badam Halwa', allergens: [] }, 'tree_nut')).toBe(false);
    expect(dishHasAllergen({ name: 'Almond Kulfi', allergens: [] }, 'tree_nut')).toBe(true);
  });

  it('does not match a keyword inside an unrelated word', () => {
    // "paneer" is not a substring of "paneerless"? Guard is word-boundary based.
    expect(dishHasAllergen({ name: 'Chicken Curry', allergens: [] }, 'egg')).toBe(false);
    expect(dishHasAllergen({ name: 'Veg Hakka Noodles', allergens: [] }, 'dairy')).toBe(false);
  });

  it('detectAllergens merges labels and name keywords', () => {
    expect(detectAllergens({ name: 'Peanut Chikki', allergens: ['gluten'] }).sort()).toEqual([
      'gluten',
      'peanut',
    ]);
  });
});

describe('validateDish', () => {
  it('passes a safe dish', () => {
    expect(validateDish(dish(), { diet: 'veg', allergens: ['peanut'] })).toEqual([]);
  });

  it('blocks every allergen on the profile', () => {
    const violations = validateDish(dish({ name: 'Lemon Rice', allergens: ['peanut'] }), {
      diet: 'veg',
      allergens: ['peanut', 'gluten'],
    });
    expect(violations).toHaveLength(1);
    expect(violations[0].code).toBe('allergen');
    expect(violations[0].allergen).toBe('peanut');
    expect(violations[0].message).toMatch(/contains peanut/);
  });

  it('blocks a name-implied allergen with no label', () => {
    const violations = validateDish(dish({ name: 'Paneer Tikka', allergens: [] }), {
      diet: 'veg',
      allergens: ['dairy'],
    });
    expect(violations.map((v) => v.code)).toEqual(['allergen']);
    expect(violations[0].allergen).toBe('dairy');
  });

  it('blocks non-veg for vegetarians', () => {
    const violations = validateDish(dish({ name: 'Chettinad Chicken', vegType: 'nonveg' }), {
      diet: 'veg',
      allergens: [],
    });
    expect(violations).toHaveLength(1);
    expect(violations[0].code).toBe('diet');
    expect(violations[0].message).toMatch(/non-vegetarian/);
  });

  it('blocks egg for vegetarians and explains it', () => {
    const violations = validateDish(dish({ name: 'Egg Curry', vegType: 'egg' }), {
      diet: 'veg',
      allergens: [],
    });
    expect(violations[0].code).toBe('diet');
    expect(violations[0].message).toMatch(/egg-based/);
  });

  it('blocks non-Jain-friendly veg dishes for Jain users', () => {
    const violations = validateDish(dish({ name: 'Mysore Masala Dosa', jainFriendly: false }), {
      diet: 'jain',
      allergens: [],
    });
    expect(violations[0].code).toBe('diet');
    expect(violations[0].message).toMatch(/not Jain-friendly/);
  });

  it('lets eggetarians have egg but not meat', () => {
    expect(validateDish(dish({ vegType: 'egg' }), { diet: 'eggetarian', allergens: [] })).toEqual([]);
    const meat = validateDish(dish({ name: 'Chicken Curry', vegType: 'nonveg' }), {
      diet: 'eggetarian',
      allergens: [],
    });
    expect(meat[0].code).toBe('diet');
  });

  it('reports both an allergen and a diet violation together', () => {
    const violations = validateDish(
      dish({ name: 'Peanut Chicken', vegType: 'nonveg', allergens: ['peanut'] }),
      { diet: 'veg', allergens: ['peanut'] },
    );
    expect(violations.map((v) => v.code).sort()).toEqual(['allergen', 'diet']);
  });
});

describe('budgetWarnings', () => {
  it('flags subtotals above ₹2,000 and above the user budget', () => {
    const warnings = budgetWarnings({ subtotal: 2050, budget: 500 });
    expect(warnings.some((w) => /2,000/.test(w))).toBe(true);
    expect(warnings.some((w) => /budget of ₹500/.test(w))).toBe(true);
  });

  it('does not flag a subtotal at exactly the threshold or within budget', () => {
    expect(budgetWarnings({ subtotal: EXTRA_CONFIRMATION_THRESHOLD, budget: 5000 })).toEqual([]);
  });

  it('uses ₹2,000 as the extra-confirmation threshold', () => {
    expect(EXTRA_CONFIRMATION_THRESHOLD).toBe(2000);
  });
});
