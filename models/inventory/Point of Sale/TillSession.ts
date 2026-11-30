import { Doc } from 'fyo/model/doc';
import { ListViewSettings } from 'fyo/model/types';
import type { Money } from 'pesa';

/**
 * Pacioli (#21, lead core2-task r11): a till session, from opening to the
 * batch that posts it. Written only by the session core
 * (models/inventory/Point of Sale/tillSessionCore.ts); nothing it holds
 * posts.
 */
export class TillSession extends Doc {
  till?: string | null;
  cashier?: string;
  status?: 'open' | 'closingRequested' | 'approved' | 'posted' | 'rejected';
  location?: string | null;
  cashAccount?: string;
  openedAt?: Date;
  openingTotal?: Money;
  ledgerAtOpen?: Money;
  openingDifference?: Money;
  closedAt?: Date | null;
  closedBy?: string | null;
  closingTotal?: Money;
  closingEntry?: string | null;
  batch?: string | null;

  static getListViewSettings(): ListViewSettings {
    return {
      columns: ['name', 'till', 'cashier', 'status', 'openedAt', 'closedAt'],
    };
  }
}
