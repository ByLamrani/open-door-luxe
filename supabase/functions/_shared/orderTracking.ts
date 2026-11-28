export interface TrackingOrderRecord {
  user_id: string | null;
  order_id: string;
  status: string;
  created_at: string;
  items?: unknown;
  total?: number | string | null;
  shipping_info?: unknown;
}

export const serializeTrackedOrder = (order: TrackingOrderRecord, viewerId: string | null) => {
  const isOwner = Boolean(viewerId && order.user_id === viewerId);
  const publicStatus = {
    order_id: order.order_id,
    status: order.status,
    created_at: order.created_at,
    is_owner: isOwner,
  };

  if (!isOwner) return publicStatus;

  return {
    ...publicStatus,
    items: Array.isArray(order.items) ? order.items : [],
    total: Number(order.total ?? 0),
    shipping_info: order.shipping_info ?? null,
  };
};