import { CheckCircle2, Clock, RotateCcw } from "lucide-react";
import { ORDER_STEPS, type OrderMemory, type OrderRecord } from "../types.ts";

interface OrdersViewProps {
  orders: OrderRecord[];
  memory: OrderMemory | null;
  onAdvanceOrder: (orderId: string) => Promise<void>;
  onCancelOrder: (orderId: string) => Promise<void>;
  onReorderDish: (dishId: string) => Promise<void>;
}

export function OrdersView({
  orders,
  memory,
  onAdvanceOrder,
  onCancelOrder,
  onReorderDish,
}: OrdersViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#171614]">Orders</h1>
          <p className="text-sm text-[#5D5852] mt-1">
            Live order updates stream automatically from the simulator via SSE.
          </p>
        </div>

        {memory && memory.favorite_restaurant && (
          <div className="text-xs text-[#5D5852]">
            Favorite kitchen: <strong className="text-[#171614]">{memory.favorite_restaurant.name}</strong> (
            <span className="tabular-nums">{memory.favorite_restaurant.count}</span> order
            {memory.favorite_restaurant.count === 1 ? "" : "s"})
          </div>
        )}
      </div>

      {/* Reorder usuals row (G2 memory) */}
      {memory && memory.usual_items.length > 0 && (
        <div className="rounded-xl border border-[#E6E3DD] bg-white p-5">
          <p className="text-xs font-medium text-[#5D5852] mb-3">Order again from your history</p>
          <div className="flex flex-wrap gap-3">
            {memory.usual_items.map((item) => (
              <button
                key={item.dish_id}
                type="button"
                onClick={() => void onReorderDish(item.dish_id)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] hover:bg-[#F3F1EC] text-xs font-medium text-[#171614] cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#D94826]" aria-hidden="true" />
                <span>{item.dish_name}</span>
                <span className="text-[#5D5852]">· {item.restaurant_name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {orders.length === 0 ? (
        <div className="py-16 text-center rounded-xl border border-[#E6E3DD] bg-white">
          <p className="text-sm font-medium text-[#171614]">No orders yet</p>
          <p className="text-xs text-[#5D5852] mt-1">
            Ask Genie to build an order, preview it, and confirm to watch live status updates here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const stepIdx = ORDER_STEPS.indexOf(order.status);
            const canCancel =
              order.status === "PLACED" || order.status === "ACCEPTED" || order.status === "PREPARING";
            const isFinal = order.status === "DELIVERED" || order.status === "CANCELLED";

            return (
              <article key={order.id} className="rounded-xl border border-[#E6E3DD] bg-white p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-mono text-[#5D5852]">
                      {order.id} · confirmation {order.confirmation_id}
                    </p>
                    <h2 className="font-display text-lg font-semibold text-[#171614] mt-0.5">
                      {order.restaurant_name}
                    </h2>
                    <p className="text-xs text-[#5D5852] mt-0.5">
                      {order.restaurant_cuisine} · To {order.address}
                    </p>
                  </div>

                  <div className="text-left sm:text-right shrink-0">
                    <p
                      className={`text-sm font-semibold ${
                        order.status === "CANCELLED"
                          ? "text-[#B42318]"
                          : order.status === "DELIVERED"
                            ? "text-[#1E6B4B]"
                            : "text-[#D94826]"
                      }`}
                    >
                      {order.status.replace(/_/g, " ")}
                    </p>
                    <p className="text-sm font-mono font-semibold text-[#171614] mt-0.5 tabular-nums">
                      ₹{order.total}
                    </p>
                  </div>
                </div>

                {/* Progress bar */}
                {order.status !== "CANCELLED" && (
                  <div className="grid grid-cols-5 gap-2">
                    {ORDER_STEPS.map((st, idx) => {
                      const active = idx <= stepIdx;
                      return (
                        <div key={st} className="space-y-1.5">
                          <div className={`h-1.5 rounded-full ${active ? "bg-[#1E6B4B]" : "bg-[#E6E3DD]"}`} />
                          <p className={`text-[11px] leading-tight ${active ? "text-[#171614] font-medium" : "text-[#847E76]"}`}>
                            {st.replace(/_/g, " ")}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Items */}
                <ul className="border-t border-[#E6E3DD] pt-3 space-y-1 text-xs text-[#5D5852]">
                  {order.items.map((item) => (
                    <li key={item.dish_id} className="flex justify-between tabular-nums">
                      <span>
                        {item.quantity}x {item.dish_name}
                      </span>
                      <span className="font-mono text-[#171614]">₹{item.line_total}</span>
                    </li>
                  ))}
                </ul>

                <div className="border-t border-[#E6E3DD] pt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-[#5D5852] tabular-nums">
                    {order.status === "DELIVERED" ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#1E6B4B]" aria-hidden="true" />
                    ) : (
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    ETA {order.eta_minutes} min · Updated {new Date(order.updated_at).toLocaleTimeString()}
                  </span>

                  {!isFinal && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void onAdvanceOrder(order.id)}
                        className="px-3 py-1.5 rounded-lg border border-[#E6E3DD] text-[#171614] hover:bg-[#F3F1EC] font-medium cursor-pointer"
                      >
                        Advance stage
                      </button>
                      {canCancel && (
                        <button
                          type="button"
                          onClick={() => void onCancelOrder(order.id)}
                          className="px-3 py-1.5 rounded-lg text-[#B42318] hover:bg-[#FEF3F2] font-medium cursor-pointer"
                        >
                          Cancel order
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
