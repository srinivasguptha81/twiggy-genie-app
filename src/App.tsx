import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { api, ApiError, streamChat } from "./api.ts";
import { CartPanel } from "./components/CartPanel.tsx";
import { GenieChat } from "./components/GenieChat.tsx";
import { GroupOrderView } from "./components/GroupOrderView.tsx";
import { Header } from "./components/Header.tsx";
import { McpEvalsView } from "./components/McpEvalsView.tsx";
import { OrdersView } from "./components/OrdersView.tsx";
import { ProfileView } from "./components/ProfileView.tsx";
import { RestaurantsView } from "./components/RestaurantsView.tsx";
import type {
  ActiveTab,
  CartSummary,
  ChatMessage,
  OrderConfirmation,
  OrderMemory,
  OrderRecord,
  ToolTraceEntry,
  UserProfile,
} from "./types.ts";

export default function App() {
  const [groupCode, setGroupCode] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("group");
  });

  // Session bearer token strictly in React memory (never localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>("genie");
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [cartError, setCartError] = useState<string | null>(null);
  const [cartBusy, setCartBusy] = useState(false);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [pendingPreview, setPendingPreview] = useState<OrderConfirmation | null>(null);

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [memory, setMemory] = useState<OrderMemory | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sending, setSending] = useState(false);
  const eventSourceRef = useRef<EventSource | null>(null);

  // Initialize fresh isolated sandbox diner session on boot (zero login friction)
  useEffect(() => {
    if (groupCode) return;
    let cancelled = false;
    api
      .mintEvalToken({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 500,
        name: "Ananya Rao",
      })
      .then((res) => {
        if (!cancelled) {
          setToken(res.token);
          setUser(res.user);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setBootError(err instanceof Error ? err.message : "Could not connect to Twiggy backend.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [groupCode]);

  // Fetch cart, orders, and memory whenever session token changes, and subscribe to SSE live updates (G3)
  useEffect(() => {
    if (!token) return;

    void api.getCart(token).then(setCart).catch(() => {});
    void api
      .getOrders(token)
      .then((res) => {
        setOrders(res.orders);
        setMemory(res.memory);
      })
      .catch(() => {});

    eventSourceRef.current?.close();
    const es = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
    eventSourceRef.current = es;

    es.onmessage = (e) => {
      try {
        const evt = JSON.parse(e.data) as { type: string; payload?: unknown };
        if (evt.type === "cart_update" && evt.payload) {
          setCart(evt.payload as CartSummary);
        } else if (evt.type === "group_update" && evt.payload) {
          const gp = evt.payload as { cart: CartSummary };
          if (gp.cart) setCart(gp.cart);
        } else if (evt.type === "order_update" && evt.payload) {
          const updated = evt.payload as OrderRecord;
          setOrders((prev) => {
            const exists = prev.some((o) => o.id === updated.id);
            return exists ? prev.map((o) => (o.id === updated.id ? updated : o)) : [updated, ...prev];
          });
          setMessages((prev) =>
            prev.map((m) => (m.order && m.order.id === updated.id ? { ...m, order: updated } : m))
          );
          if (token) {
            void api.getOrders(token).then((res) => setMemory(res.memory)).catch(() => {});
          }
        }
      } catch {
        // Ignore malformed SSE payload
      }
    };

    return () => {
      es.close();
    };
  }, [token]);

  if (groupCode) {
    return (
      <GroupOrderView
        code={groupCode}
        onExit={() => {
          const url = new URL(window.location.href);
          url.searchParams.delete("group");
          window.history.replaceState({}, "", url.pathname + url.search);
          setGroupCode(null);
        }}
      />
    );
  }

  if (bootError) {
    return (
      <div className="min-h-screen bg-[#FAF9F7] flex items-center justify-center p-6">
        <div className="max-w-md rounded-xl border border-[#E6E3DD] bg-white p-6 text-center space-y-2">
          <h1 className="font-display text-xl font-bold text-[#171614]">Twiggy Genie unavailable</h1>
          <p className="text-sm text-[#5D5852]">{bootError}</p>
        </div>
      </div>
    );
  }

  if (!token || !user) {
    return (
      <div className="min-h-screen bg-[#FAF9F7] flex items-center justify-center p-6">
        <p className="font-display text-lg font-medium text-[#5D5852]">Loading Twiggy Genie…</p>
      </div>
    );
  }

  const handleSessionChanged = (newToken: string, newUser: UserProfile) => {
    setToken(newToken);
    setUser(newUser);
    setMessages([]);
    setPendingPreview(null);
    setCartError(null);
  };

  const handleUpdateQty = async (dishId: string, quantity: number) => {
    setCartBusy(true);
    setCartError(null);
    try {
      const updated = await api.updateCartQty(token, dishId, quantity);
      setCart(updated);
      setPendingPreview(null);
    } catch (err) {
      setCartError(err instanceof Error ? err.message : "Could not update item.");
    } finally {
      setCartBusy(false);
    }
  };

  const handleClearCart = async () => {
    setCartBusy(true);
    setCartError(null);
    try {
      const cleared = await api.clearCart(token);
      setCart(cleared);
      setPendingPreview(null);
    } finally {
      setCartBusy(false);
    }
  };

  const handlePreviewOrder = async () => {
    setCartBusy(true);
    setCartError(null);
    try {
      const preview = await api.previewOrder(token);
      setPendingPreview(preview);
    } catch (err) {
      setCartError(err instanceof ApiError ? err.message : "Could not preview order.");
    } finally {
      setCartBusy(false);
    }
  };

  const handleConfirmOrder = async (confirmationId: string, highValueConfirmed?: boolean) => {
    setCartBusy(true);
    setCartError(null);
    try {
      const order = await api.placeOrder(token, confirmationId, highValueConfirmed);
      setPendingPreview((prev) => (prev && prev.confirmation_id === confirmationId ? { ...prev, used: true } : prev));
      setOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
      setMessages((prev) => [
        ...prev.map((m) =>
          m.preview && m.preview.confirmation_id === confirmationId
            ? { ...m, preview: { ...m.preview, used: true } }
            : m
        ),
        {
          id: `ord_msg_${Date.now()}`,
          role: "assistant",
          content: `Order ${order.id} placed with ${order.restaurant_name} for ₹${order.total}. Live status updates will appear below.`,
          order,
        },
      ]);
      void api.getCart(token).then(setCart);
      void api.getOrders(token).then((res) => setMemory(res.memory));
      setCartDrawerOpen(false);
    } catch (err) {
      setCartError(err instanceof ApiError ? err.message : "Order could not be placed.");
    } finally {
      setCartBusy(false);
    }
  };

  const handleCreateGroupLink = async () => {
    const res = await api.createGroupOrder(token);
    return res.share_path;
  };

  const handleAdvanceOrder = async (orderId: string) => {
    const updated = await api.advanceOrder(token, orderId);
    setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
  };

  const handleCancelOrder = async (orderId: string) => {
    const updated = await api.cancelOrder(token, orderId);
    setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
  };

  const handleReorderDish = async (dishId: string) => {
    try {
      const res = await api.addToCart(token, { dish_id: dishId, quantity: 1 });
      setCart(res.cart);
      setActiveTab("genie");
    } catch (err) {
      setCartError(err instanceof Error ? err.message : "Could not reorder dish.");
      setCartDrawerOpen(true);
    }
  };

  const handleSendMessage = async (text: string) => {
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      content: text,
    };
    const assistantId = `a_${Date.now() + 1}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      toolCalls: [],
      streaming: true,
    };

    const historyPayload = messages
      .filter((m) => !m.error && m.content)
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setSending(true);
    setCartError(null);

    await streamChat(token, text, historyPayload, {
      onToolResult: (trace: ToolTraceEntry) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, toolCalls: [...(m.toolCalls ?? []), trace] } : m
          )
        );
      },
      onTextDelta: (delta) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + delta } : m))
        );
      },
      onPreview: (preview) => {
        setPendingPreview(preview);
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, preview } : m)));
      },
      onOrderPlaced: (order) => {
        setOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, order } : m)));
      },
      onCartUpdate: (updatedCart) => {
        setCart(updatedCart);
      },
      onDone: (payload) => {
        setCart(payload.cart);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: payload.reply,
                  toolCalls: payload.toolCalls,
                  preview: payload.preview,
                  order: payload.order,
                  latencyMs: payload.latencyMs,
                  streaming: false,
                }
              : m
          )
        );
        setSending(false);
      },
      onError: (errMsg) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, error: errMsg, streaming: false } : m))
        );
        setSending(false);
      },
    });
  };

  const activeOrders = orders.filter((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED");

  return (
    <div className="min-h-screen bg-[#FAF9F7] text-[#171614] flex flex-col">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        cartCount={cart?.item_count ?? 0}
        onOpenCart={() => setCartDrawerOpen(true)}
      />

      {/* Compact mobile tab switcher */}
      <nav
        className="md:hidden flex items-center gap-1 px-4 py-2 border-b border-[#E6E3DD] bg-white overflow-x-auto"
        aria-label="Mobile navigation"
      >
        {(
          [
            { id: "genie", label: "Genie" },
            { id: "restaurants", label: "Restaurants" },
            { id: "orders", label: "Orders" },
            { id: "mcp", label: "MCP & Evals" },
            { id: "profile", label: "Profile" },
          ] as Array<{ id: ActiveTab; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === item.id ? "bg-[#171614] text-white" : "text-[#5D5852]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5">
        {activeTab === "genie" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 h-[calc(100vh-116px)] min-h-[600px]">
            <div className="lg:col-span-8 xl:col-span-8 h-full min-h-0">
              <GenieChat
                user={user}
                messages={messages}
                activeOrders={activeOrders}
                memory={memory}
                sending={sending}
                onSendMessage={handleSendMessage}
                onConfirmOrder={handleConfirmOrder}
                onClearChat={() => {
                  setMessages([]);
                  setPendingPreview(null);
                }}
                onAdvanceOrder={handleAdvanceOrder}
                onCancelOrder={handleCancelOrder}
              />
            </div>

            <div className="hidden lg:block lg:col-span-4 xl:col-span-4 h-full min-h-0">
              <CartPanel
                user={user}
                cart={cart}
                pendingPreview={pendingPreview}
                onUpdateQty={handleUpdateQty}
                onClearCart={handleClearCart}
                onPreviewOrder={handlePreviewOrder}
                onConfirmOrder={handleConfirmOrder}
                onCreateGroupLink={handleCreateGroupLink}
                busy={cartBusy}
                error={cartError}
              />
            </div>
          </div>
        )}

        {activeTab === "restaurants" && (
          <RestaurantsView
            token={token}
            user={user}
            onCartUpdated={(updated) => {
              setCart(updated);
              setPendingPreview(null);
            }}
          />
        )}

        {activeTab === "orders" && (
          <OrdersView
            orders={orders}
            memory={memory}
            onAdvanceOrder={handleAdvanceOrder}
            onCancelOrder={handleCancelOrder}
            onReorderDish={handleReorderDish}
          />
        )}

        {activeTab === "mcp" && <McpEvalsView currentToken={token} />}

        {activeTab === "profile" && (
          <ProfileView
            token={token}
            user={user}
            onUserUpdated={(updated) => {
              setUser(updated);
              setPendingPreview(null);
              void api.getCart(token).then(setCart);
            }}
            onSessionChanged={handleSessionChanged}
          />
        )}
      </main>

      {/* Cart Slide-over Drawer (used on mobile and non-Genie tabs) */}
      {cartDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/35">
          <div className="w-full max-w-md h-full bg-[#FAF9F7] p-4 flex flex-col gap-3 shadow-xl">
            <div className="flex items-center justify-between px-1">
              <span className="font-display text-lg font-bold text-[#171614]">Live Cart</span>
              <button
                type="button"
                onClick={() => setCartDrawerOpen(false)}
                aria-label="Close cart"
                className="p-1.5 rounded-lg hover:bg-[#E6E3DD] text-[#5D5852] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <CartPanel
                user={user}
                cart={cart}
                pendingPreview={pendingPreview}
                onUpdateQty={handleUpdateQty}
                onClearCart={handleClearCart}
                onPreviewOrder={handlePreviewOrder}
                onConfirmOrder={handleConfirmOrder}
                onCreateGroupLink={handleCreateGroupLink}
                busy={cartBusy}
                error={cartError}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
