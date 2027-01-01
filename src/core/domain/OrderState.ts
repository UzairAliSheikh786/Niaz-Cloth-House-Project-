/**
 * Authoritative Order Lifecycle State Machine
 * Supports: Pending -> Confirmed -> Processing -> Shipped -> Delivered
 * Plus terminal/exception stages: Cancelled, Failed, Returned
 */

import type { Order, OrderAuditEvent, OrderStatus } from '../../types.ts';

export abstract class AbstractOrderState {
  protected readonly statusName: OrderStatus;

  constructor(statusName: OrderStatus) {
    this.statusName = statusName;
  }

  public getStatusName(): OrderStatus {
    return this.statusName;
  }

  public abstract canCancel(): boolean;
  public abstract canDispatch(): boolean;
  public abstract canDeliver(): boolean;
  public abstract canReturn(): boolean;
  public abstract shouldRestoreStock(): boolean;
  public abstract getNextAvailableStatuses(): OrderStatus[];
}

export class PendingOrderState extends AbstractOrderState {
  constructor() {
    super('Pending');
  }
  public canCancel(): boolean {
    return true;
  }
  public canDispatch(): boolean {
    return false;
  }
  public canDeliver(): boolean {
    return false;
  }
  public canReturn(): boolean {
    return false;
  }
  public shouldRestoreStock(): boolean {
    return false;
  }
  public getNextAvailableStatuses(): OrderStatus[] {
    return ['Confirmed', 'Processing', 'Cancelled', 'Failed'];
  }
}

export class ConfirmedOrderState extends AbstractOrderState {
  constructor() {
    super('Confirmed');
  }
  public canCancel(): boolean {
    return true;
  }
  public canDispatch(): boolean {
    return true;
  }
  public canDeliver(): boolean {
    return false;
  }
  public canReturn(): boolean {
    return false;
  }
  public shouldRestoreStock(): boolean {
    return false;
  }
  public getNextAvailableStatuses(): OrderStatus[] {
    return ['Processing', 'Shipped', 'Cancelled'];
  }
}

export class ProcessingOrderState extends AbstractOrderState {
  constructor() {
    super('Processing');
  }
  public canCancel(): boolean {
    return true;
  }
  public canDispatch(): boolean {
    return true;
  }
  public canDeliver(): boolean {
    return false;
  }
  public canReturn(): boolean {
    return false;
  }
  public shouldRestoreStock(): boolean {
    return false;
  }
  public getNextAvailableStatuses(): OrderStatus[] {
    return ['Shipped', 'Delivered', 'Cancelled', 'Failed'];
  }
}

export class ShippedOrderState extends AbstractOrderState {
  constructor() {
    super('Shipped');
  }
  public canCancel(): boolean {
    return false;
  }
  public canDispatch(): boolean {
    return false;
  }
  public canDeliver(): boolean {
    return true;
  }
  public canReturn(): boolean {
    return true;
  }
  public shouldRestoreStock(): boolean {
    return false;
  }
  public getNextAvailableStatuses(): OrderStatus[] {
    return ['Delivered', 'Returned'];
  }
}

export class DeliveredOrderState extends AbstractOrderState {
  constructor() {
    super('Delivered');
  }
  public canCancel(): boolean {
    return false;
  }
  public canDispatch(): boolean {
    return false;
  }
  public canDeliver(): boolean {
    return false;
  }
  public canReturn(): boolean {
    return true;
  }
  public shouldRestoreStock(): boolean {
    return false;
  }
  public getNextAvailableStatuses(): OrderStatus[] {
    return ['Returned'];
  }
}

export class CancelledOrderState extends AbstractOrderState {
  constructor() {
    super('Cancelled');
  }
  public canCancel(): boolean {
    return false;
  }
  public canDispatch(): boolean {
    return false;
  }
  public canDeliver(): boolean {
    return false;
  }
  public canReturn(): boolean {
    return false;
  }
  public shouldRestoreStock(): boolean {
    return true;
  }
  public getNextAvailableStatuses(): OrderStatus[] {
    return [];
  }
}

export class FailedOrderState extends AbstractOrderState {
  constructor() {
    super('Failed');
  }
  public canCancel(): boolean {
    return true;
  }
  public canDispatch(): boolean {
    return false;
  }
  public canDeliver(): boolean {
    return false;
  }
  public canReturn(): boolean {
    return false;
  }
  public shouldRestoreStock(): boolean {
    return true;
  }
  public getNextAvailableStatuses(): OrderStatus[] {
    return ['Pending', 'Cancelled'];
  }
}

export class ReturnedOrderState extends AbstractOrderState {
  constructor() {
    super('Returned');
  }
  public canCancel(): boolean {
    return false;
  }
  public canDispatch(): boolean {
    return false;
  }
  public canDeliver(): boolean {
    return false;
  }
  public canReturn(): boolean {
    return false;
  }
  public shouldRestoreStock(): boolean {
    return true;
  }
  public getNextAvailableStatuses(): OrderStatus[] {
    return [];
  }
}

export const ALL_ORDER_STATUSES: OrderStatus[] = [
  'Pending',
  'Confirmed',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
  'Failed',
  'Returned',
];

export class DomainOrder {
  private readonly _order: Order;
  private _state: AbstractOrderState;

  constructor(order: Order) {
    this._order = {
      ...order,
      auditEvents: Array.isArray(order.auditEvents) ? [...order.auditEvents] : [],
    };
    this._state = DomainOrder.resolveState(order.status);
  }

  public static resolveState(status: OrderStatus): AbstractOrderState {
    switch (status) {
      case 'Confirmed':
        return new ConfirmedOrderState();
      case 'Processing':
        return new ProcessingOrderState();
      case 'Shipped':
        return new ShippedOrderState();
      case 'Delivered':
        return new DeliveredOrderState();
      case 'Cancelled':
        return new CancelledOrderState();
      case 'Failed':
        return new FailedOrderState();
      case 'Returned':
        return new ReturnedOrderState();
      case 'Pending':
      default:
        return new PendingOrderState();
    }
  }

  public getId(): string {
    return this._order.id;
  }

  public getCustomerName(): string {
    return this._order.customer?.fullName || 'Valued Customer';
  }

  public getTotal(): number {
    return this._order.total;
  }

  public getStatus(): OrderStatus {
    return this._state.getStatusName();
  }

  public getAllowedNextStatuses(): OrderStatus[] {
    return this._state.getNextAvailableStatuses();
  }

  public canTransitionTo(nextStatus: OrderStatus): boolean {
    if (nextStatus === this._state.getStatusName()) {
      return true;
    }
    return this._state.getNextAvailableStatuses().includes(nextStatus);
  }

  public transitionTo(
    nextStatus: OrderStatus,
    actor = 'System',
    actorRole: OrderAuditEvent['actorRole'] = 'admin',
    note?: string
  ): boolean {
    if (!this.canTransitionTo(nextStatus)) {
      return false;
    }
    const previousStatus = this._state.getStatusName();
    if (previousStatus === nextStatus) {
      return true;
    }
    this._state = DomainOrder.resolveState(nextStatus);
    this._order.status = nextStatus;
    this._order.auditEvents = [
      ...(this._order.auditEvents || []),
      {
        id: `evt-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        timestamp: new Date().toISOString(),
        actor,
        actorRole,
        fromStatus: previousStatus,
        toStatus: nextStatus,
        action: `Status transitioned from ${previousStatus} to ${nextStatus}`,
        note,
      },
    ];
    return true;
  }

  /**
   * Transitions a Failed order to Confirmed strictly after server-verified gateway payment retry.
   * Keeps all status mutations inside the DomainOrder state machine with a full audit event.
   */
  public confirmVerifiedPaymentRetry(
    actor: string,
    note?: string
  ): boolean {
    const previousStatus = this._state.getStatusName();
    if (previousStatus !== 'Failed') {
      return this.transitionTo('Confirmed', actor, 'webhook', note);
    }
    this._state = DomainOrder.resolveState('Confirmed');
    this._order.status = 'Confirmed';
    this._order.auditEvents = [
      ...(this._order.auditEvents || []),
      {
        id: `evt-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        timestamp: new Date().toISOString(),
        actor,
        actorRole: 'webhook',
        fromStatus: 'Failed',
        toStatus: 'Confirmed',
        action: note || 'Verified payment retry transitioned Failed to Confirmed',
      },
    ];
    return true;
  }

  public toOrder(): Order {
    return {
      ...this._order,
      status: this._state.getStatusName(),
    };
  }
}
