/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface Ingredient {
  id: string;
  name: string;
  unit: string; // e.g. "kg", "g", "l", "ml", "piece"
  pricePerUnit: number;
  pinned?: boolean;
  order?: number;
  ownerId: string;
  updatedAt: string;
}

export interface Dish {
  id: string;
  name: string;
  description?: string;
  wastagePercent?: number; // e.g. 5 for 5%
  prepCost?: number; // preparation cost
  overheads?: number; // overhead cost
  yieldQuantity: number; // divided by to find "single" quantity cost
  yieldUnit: string; // e.g. "piece", "kg", "serving"
  isBulk?: boolean; // whether this is a bulk dish
  servingsCount?: number; // how many servings are in this bulk dish
  pinned?: boolean;
  order?: number;
  ownerId: string;
  updatedAt: string;
}

export interface DishIngredient {
  id: string;
  dishId: string;
  itemType: 'ingredient' | 'dish';
  itemId: string; // references Ingredient.id or Dish.id
  quantity: number;
  unit: string; // e.g. user selects "g" or "kg"
  order?: number;
}

export interface DatabaseBackup {
  id: string;
  createdAt: string;
  label: string;
  dataJson: string; // Stringified state of ingredients, dishes & mappings
  ownerId: string;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}
