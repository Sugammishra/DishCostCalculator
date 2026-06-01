/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Ingredient, Dish, DishIngredient } from '../types';

/**
 * Standard unit abbreviations and aliases mapping to base classes (mass vs volume vs static).
 */
export const UNIT_TYPES = {
  MASS: ['kg', 'g', 'kilogram', 'kilograms', 'gram', 'grams'],
  VOLUME: ['l', 'ltr', 'litre', 'litres', 'liter', 'liters', 'ml', 'milliliter', 'milliliters'],
};

/**
 * Converts quantity safely between units when they are compatible.
 */
export function convertUnit(quantity: number, fromUnit: string, toUnit: string): number {
  const f = fromUnit.toLowerCase().trim();
  const t = toUnit.toLowerCase().trim();
  
  if (f === t) return quantity;

  // Mass checks
  const isFromMass = UNIT_TYPES.MASS.includes(f);
  const isToMass = UNIT_TYPES.MASS.includes(t);
  
  if (isFromMass && isToMass) {
    // Standardizes both to 'g' then converts to target
    let inGrams = quantity;
    if (f === 'kg' || f === 'kilogram' || f === 'kilograms') {
      inGrams = quantity * 1000;
    }
    
    if (t === 'kg' || t === 'kilogram' || t === 'kilograms') {
      return inGrams / 1000;
    }
    return inGrams;
  }

  // Volume checks
  const isFromVol = UNIT_TYPES.VOLUME.includes(f);
  const isToVol = UNIT_TYPES.VOLUME.includes(t);
  
  if (isFromVol && isToVol) {
    // Standardizes both to 'ml' then converts to target
    let inMl = quantity;
    if (f === 'l' || f === 'ltr' || f === 'litre' || f === 'litres' || f === 'liter' || f === 'liters') {
      inMl = quantity * 1000;
    }
    
    if (t === 'l' || t === 'ltr' || t === 'litre' || t === 'litres' || t === 'liter' || t === 'liters') {
      return inMl / 1000;
    }
    return inMl;
  }

  // If unit types are incompatible (e.g. piece to kg), we do not convert, returning quantity unmodified as a fallback
  return quantity;
}

/**
 * Checks if adding targetSubDishId to originalDishId would create a circular dependency.
 * This ensures no infinite recursion can occur in cost calculation.
 */
export function checkCircularReference(
  originalDishId: string,
  targetSubDishId: string,
  mappings: Record<string, DishIngredient[]>
): boolean {
  if (originalDishId === targetSubDishId) return true;

  const visited = new Set<string>();
  const queue: string[] = [targetSubDishId];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === originalDishId) {
      return true;
    }
    if (visited.has(current)) continue;
    visited.add(current);

    const children = mappings[current] || [];
    for (const child of children) {
      if (child.itemType === 'dish') {
        if (child.itemId === originalDishId) {
          return true;
        }
        if (!visited.has(child.itemId)) {
          queue.push(child.itemId);
        }
      }
    }
  }

  return false;
}

export interface DishCostBreakdown {
  id: string;
  name: string;
  ingredientsSubtotal: number;
  wastageCost: number;
  prepCost: number;
  overheadsPrice: number;
  totalCost: number; // Sum of subtotal + wastage + prep + overheads
  yieldQuantity: number;
  unitCost: number; // Total / yieldQuantity
  ingredientDetails: {
    mappingId: string;
    itemId: string;
    name: string;
    itemType: 'ingredient' | 'dish';
    requestedQuantity: number;
    requestedUnit: string;
    resolvedQuantityInBaseUnit: number; // Converted quantity
    baseUnitCost: number; // Cost of 1 unit of this item
    calculatedCost: number; // Usage * base unit cost
    isCoerced: boolean; // True if unable to convert units cleanly
    unresolvedUnitConflict?: boolean;
  }[];
  isBulk?: boolean;
  servingsCount?: number;
  servingCost?: number;
  servingQuantity?: number;
}

/**
 * Resolves the cost of all dishes in topological or recursive fashion.
 * Handles missing values, performs proper unit conversions, and avoids crashes.
 */
export function calculateAllDishCosts(
  dishes: Dish[],
  ingredients: Ingredient[],
  mappings: Record<string, DishIngredient[]>
): Record<string, DishCostBreakdown> {
  const results: Record<string, DishCostBreakdown> = {};
  const ingredientMap = new Map(ingredients.map(i => [i.id, i]));
  const dishMap = new Map(dishes.map(d => [d.id, d]));

  // To resolve nested dishes safely without loop deadlocks, we do a bounded recursive evaluation with memoization.
  const resolving = new Set<string>();

  function resolveDishCost(dishId: string): DishCostBreakdown {
    // If already calculated, return memoized result
    if (results[dishId]) {
      return results[dishId];
    }

    const dish = dishMap.get(dishId);
    if (!dish) {
      // Return a blank structure in case dish doesn't exist
      return {
        id: dishId,
        name: 'Unknown Dish',
        ingredientsSubtotal: 0,
        wastageCost: 0,
        prepCost: 0,
        overheadsPrice: 0,
        totalCost: 0,
        yieldQuantity: 1,
        unitCost: 0,
        ingredientDetails: [],
        isBulk: false,
        servingsCount: 1,
        servingCost: 0,
        servingQuantity: 1,
      };
    }

    if (resolving.has(dishId)) {
      // Settle loop by returning 0 cost to break infinite loops
      const subDishPrep = Number(dish.prepCost) || 0;
      const subDishOverheads = Number(dish.overheads) || 0;
      const subDishYield = Number(dish.yieldQuantity) || 1;
      return {
        id: dishId,
        name: `${dish.name} (Loop Error)`,
        ingredientsSubtotal: 0,
        wastageCost: 0,
        prepCost: subDishPrep,
        overheadsPrice: subDishOverheads,
        totalCost: subDishPrep + subDishOverheads,
        yieldQuantity: subDishYield,
        unitCost: (subDishPrep + subDishOverheads) / subDishYield,
        ingredientDetails: [],
        isBulk: dish.isBulk || false,
        servingsCount: dish.isBulk ? (dish.servingsCount || 1) : 1,
        servingCost: dish.isBulk ? ((subDishPrep + subDishOverheads) / (dish.servingsCount || 1)) : ((subDishPrep + subDishOverheads) / subDishYield),
        servingQuantity: dish.isBulk ? (subDishYield / (dish.servingsCount || 1)) : 1,
      };
    }

    resolving.add(dishId);

    const subIngredients = mappings[dishId] || [];
    let subtotal = 0;
    const details: DishCostBreakdown['ingredientDetails'] = [];

    for (const mapping of subIngredients) {
      if (mapping.itemType === 'ingredient') {
        const ing = ingredientMap.get(mapping.itemId);
        if (ing) {
          // Resolve unit conversion
          const baseUnit = ing.unit;
          const usageUnit = mapping.unit;
          
          let resolvedQuantity = Number(mapping.quantity) || 0;
          let isCoerced = false;
          let unresolvedConflict = false;

          const fromTypeMass = UNIT_TYPES.MASS.includes(usageUnit.toLowerCase());
          const toTypeMass = UNIT_TYPES.MASS.includes(baseUnit.toLowerCase());
          const fromTypeVol = UNIT_TYPES.VOLUME.includes(usageUnit.toLowerCase());
          const toTypeVol = UNIT_TYPES.VOLUME.includes(baseUnit.toLowerCase());

          // Detect type conflict
          if ((fromTypeMass && toTypeVol) || (fromTypeVol && toTypeMass)) {
            unresolvedConflict = true;
            isCoerced = true;
          } else {
            resolvedQuantity = convertUnit(resolvedQuantity, usageUnit, baseUnit);
            if (resolvedQuantity === (Number(mapping.quantity) || 0) && usageUnit.toLowerCase() !== baseUnit.toLowerCase()) {
              // No unit conversion was applied since units were unrecognized or mismatched, flagged as caution
              isCoerced = true;
            }
          }

          const baseCost = Number(ing.pricePerUnit) || 0;
          const finalItemCost = resolvedQuantity * baseCost;
          subtotal += finalItemCost;

          details.push({
            mappingId: mapping.id,
            itemId: ing.id,
            name: ing.name,
            itemType: 'ingredient',
            requestedQuantity: Number(mapping.quantity) || 0,
            requestedUnit: usageUnit,
            resolvedQuantityInBaseUnit: resolvedQuantity,
            baseUnitCost: baseCost,
            calculatedCost: finalItemCost,
            isCoerced,
            unresolvedUnitConflict: unresolvedConflict,
          });
        } else {
          details.push({
            mappingId: mapping.id,
            itemId: mapping.itemId,
            name: 'Deleted/Missing Ingredient',
            itemType: 'ingredient',
            requestedQuantity: Number(mapping.quantity) || 0,
            requestedUnit: mapping.unit,
            resolvedQuantityInBaseUnit: 0,
            baseUnitCost: 0,
            calculatedCost: 0,
            isCoerced: true,
          });
        }
      } else if (mapping.itemType === 'dish') {
        // Nested dish cost resolving
        const subDishBreakdown = resolveDishCost(mapping.itemId);
        const subDishObj = dishMap.get(mapping.itemId);

        if (subDishObj) {
          const baseUnit = subDishObj.yieldUnit || 'piece';
          let usageUnit = mapping.unit;
          
          let resolvedQuantity = Number(mapping.quantity) || 0;
          let isCoerced = false;
          let unresolvedConflict = false;

          const usageUnitClean = usageUnit.toLowerCase().trim();
          if (usageUnitClean === 'serving' || usageUnitClean === 'servings') {
            const sc = subDishObj.isBulk ? (subDishObj.servingsCount || 1) : 1;
            const yq = Number(subDishObj.yieldQuantity) || 1;
            const singleServingQty = yq / sc;
            resolvedQuantity = resolvedQuantity * singleServingQty;
            usageUnit = baseUnit; // bypass mismatch by switching to base unit
          }

          const fromTypeMass = UNIT_TYPES.MASS.includes(usageUnit.toLowerCase());
          const toTypeMass = UNIT_TYPES.MASS.includes(baseUnit.toLowerCase());
          const fromTypeVol = UNIT_TYPES.VOLUME.includes(usageUnit.toLowerCase());
          const toTypeVol = UNIT_TYPES.VOLUME.includes(baseUnit.toLowerCase());

          if ((fromTypeMass && toTypeVol) || (fromTypeVol && toTypeMass)) {
            unresolvedConflict = true;
            isCoerced = true;
          } else {
            resolvedQuantity = convertUnit(resolvedQuantity, usageUnit, baseUnit);
            if (resolvedQuantity === (Number(mapping.quantity) || 0) && usageUnit.toLowerCase() !== baseUnit.toLowerCase()) {
              isCoerced = true;
            }
          }

          // Single unit cost of the nested dish
          const baseUnitCost = Number(subDishBreakdown.unitCost) || 0;
          const finalItemCost = resolvedQuantity * baseUnitCost;
          subtotal += finalItemCost;

          details.push({
            mappingId: mapping.id,
            itemId: subDishObj.id,
            name: subDishObj.name,
            itemType: 'dish',
            requestedQuantity: Number(mapping.quantity) || 0,
            requestedUnit: mapping.unit,
            resolvedQuantityInBaseUnit: resolvedQuantity,
            baseUnitCost,
            calculatedCost: finalItemCost,
            isCoerced,
            unresolvedUnitConflict: unresolvedConflict,
          });
        } else {
          details.push({
            mappingId: mapping.id,
            itemId: mapping.itemId,
            name: 'Deleted/Missing Sub-dish',
            itemType: 'dish',
            requestedQuantity: Number(mapping.quantity) || 0,
            requestedUnit: mapping.unit,
            resolvedQuantityInBaseUnit: 0,
            baseUnitCost: 0,
            calculatedCost: 0,
            isCoerced: true,
          });
        }
      }
    }

    // Formulas:
    const wastageP = Number(dish.wastagePercent) || 0;
    const wastageCost = subtotal * (wastageP / 100);
    const pCost = Number(dish.prepCost) || 0;
    const ohCost = Number(dish.overheads) || 0;
    const totalCost = subtotal + wastageCost + pCost + ohCost;
    const yieldQty = Number(dish.yieldQuantity) || 1;
    const unitCost = totalCost / yieldQty;

    const breakdown: DishCostBreakdown = {
      id: dishId,
      name: dish.name,
      ingredientsSubtotal: subtotal,
      wastageCost,
      prepCost: pCost,
      overheadsPrice: ohCost,
      totalCost,
      yieldQuantity: yieldQty,
      unitCost,
      ingredientDetails: details,
      isBulk: dish.isBulk || false,
      servingsCount: dish.isBulk ? (dish.servingsCount || 1) : 1,
      servingCost: dish.isBulk ? (totalCost / (dish.servingsCount || 1)) : (totalCost / yieldQty),
      servingQuantity: dish.isBulk ? (yieldQty / (dish.servingsCount || 1)) : unitCost,
    };

    results[dishId] = breakdown;
    resolving.delete(dishId);
    return breakdown;
  }

  // Call solver for every dish
  for (const d of dishes) {
    resolveDishCost(d.id);
  }

  return results;
}
