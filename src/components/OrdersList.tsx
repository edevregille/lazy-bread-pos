"use client";

import { useState, useEffect, Fragment } from 'react';
import DeliveryMap from './DeliveryMap';
import {
   markOrderAsDelivered, 
   Result, 
   capturePayment,
   cancelOrder,
   formatDeliveryDate,
   markPaymentCollected,
} from '@/lib/deliveryService';
import NewOrderDialog from './NewOrderDialog';
import { products as fallbackProducts } from '@/config/config';

type OrderItem = {
  id: string;
  name: string;
  price: number;
  quantity: number;
  total: number;
  // Set on items added at delivery time (not part of the original order).
  added?: boolean;
};

interface CatalogItem {
  id: string;
  name: string;
  price: number;
}

interface Order {
  id: string;
  items: OrderItem[];
  orderType: 'online' | 'in-person';
  deliveryDate: string;
  address: string;
  city: string;
  zipCode: string;
  customerName: string;
  email: string;
  phone: string;
  comments: string;
  totalAmount: number;
  status: 'pending' | 'confirmed' | 'delivered' | 'cancelled';
  createdAt: Date;
  userId?: string;
  stripeCustomerId?: string;
  stripePaymentIntentId?: string | null;
  stripeSetupIntentId?: string;
  stripePaymentMethodId?: string;
  stripePaymentStatus?: string;
  amountCollected?: number;
  fulfillmentType?: 'pickup' | 'delivery';
  // 'other' = paid outside Stripe (cash, Venmo…), entered in the POS. Missing = card.
  paymentMethod?: 'card' | 'other';
  // Only on 'other' orders: set by "Payment collected".
  paymentStatus?: 'pending' | 'collected';
  paymentCollectedAt?: string;
}

interface OrdersResponse {
  success: boolean;
  count: number;
  orders: Order[];
}

interface DeliveryDateSummary {
  date: string;
  totalOrders: number;
  totalRevenue: number;
  breadSummary: { [key: string]: number };
  orders: Order[];
}

// Stripe rejects charges below $0.50 USD
const MIN_CHARGE_AMOUNT = 0.5;
// Guard against typos when the amount is entered by hand (mirrors the capture route).
const MAX_CHARGE_AMOUNT = 1000;
// Highest quantity selectable per line while adjusting.
const MAX_ITEM_QUANTITY = 50;

// "Order ready" text, pre-filled when opening Messages from an order's phone number.
function orderReadyMessage(order: { customerName?: string; fulfillmentType?: string }): string {
  const firstName = order.customerName?.trim().split(/\s+/)[0];
  const hi = firstName ? `Hi ${firstName}, ` : 'Hi, ';
  return order.fulfillmentType === 'pickup'
    ? `${hi}your Lazy Bread order is ready! It's in one of the grey bins on the steps at 55 NE Holman St, with your name on the bag. Come by anytime until 8pm.`
    : `${hi}your Lazy Bread order was just delivered to your porch. Enjoy!`;
}

// sms: link that opens Messages (iMessage when available) with the text pre-filled.
// US numbers are normalized to +1XXXXXXXXXX. Apple devices read the text from
// "&body=", others from "?body=". Returns null when there's no usable number.
function smsLink(phone: string | undefined, body: string): string | null {
  const digits = (phone || '').replace(/\D/g, '');
  const number =
    digits.length === 10 ? `+1${digits}`
    : digits.length === 11 && digits.startsWith('1') ? `+${digits}`
    : digits.length >= 7 ? `+${digits}`
    : null;
  if (!number) return null;
  const isApple = typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
  return `sms:${number}${isApple ? '&' : '?'}body=${encodeURIComponent(body)}`;
}

function Spinner() {
  return (
    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
    </svg>
  );
}

export default function OrdersList() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDeliveryDate, setSelectedDeliveryDate] = useState<string | null>(null);
  const [deliveryDateGroups, setDeliveryDateGroups] = useState<DeliveryDateSummary[]>([]);
  const [deliveringOrders, setDeliveringOrders] = useState<Set<string>>(new Set());
  const [deliveryMessages, setDeliveryMessages] = useState<Record<string, string>>({});
  const [capturingPayments, setCapturingPayments] = useState<Set<string>>(new Set());
  const [captureMessages, setCaptureMessages] = useState<Record<string, string>>({});
  const [editingOrders, setEditingOrders] = useState<Set<string>>(new Set());
  const [draftItems, setDraftItems] = useState<Record<string, OrderItem[]>>({});
  const [adjustmentReasons, setAdjustmentReasons] = useState<Record<string, string>>({});
  // Amount typed by hand; when set it replaces the amount computed from the items.
  const [amountOverrides, setAmountOverrides] = useState<Record<string, string>>({});
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  // "Cancel order" confirmation dialog
  const [orderToCancel, setOrderToCancel] = useState<Order | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelNotice, setCancelNotice] = useState<string | null>(null);
  // "New order" form (orders paid outside Stripe)
  const [showNewOrder, setShowNewOrder] = useState(false);
  const [deliveryDays, setDeliveryDays] = useState<string[]>([]);
  // The delivery map is hidden until asked for (it also loads Google Maps only then).
  const [showMap, setShowMap] = useState(false);
  // Completed orders are collapsed to one line; these are the ones opened by a click.
  const [expandedOrders, setExpandedOrders] = useState<Set<string>>(new Set());

  useEffect(() => {
    fetchOrders();
    fetchCatalog();
  }, []);

  // The breads offered on the website (managed in Settings). Falls back to the
  // POS product list if the config API is not reachable.
  const fetchCatalog = async () => {
    const fallback = fallbackProducts.map(p => ({ id: p.id, name: p.name, price: p.unitCost }));
    const apiUrl = process.env.NEXT_PUBLIC_CONFIG_API_URL;
    if (!apiUrl) {
      setCatalog(fallback);
      return;
    }
    try {
      const response = await fetch(apiUrl);
      const data = await response.json();
      const days: unknown = data?.config?.BUSINESS_SETTINGS?.deliveryDays;
      if (Array.isArray(days)) setDeliveryDays(days.filter((d): d is string => typeof d === 'string'));
      const breads: Array<{ id: string; name: string; price: number }> = data?.config?.BREAD_TYPES ?? [];
      const items = breads
        .filter(b => b && typeof b.price === 'number' && b.price > 0)
        .map(b => ({ id: b.id, name: b.name, price: b.price }));
      setCatalog(items.length > 0 ? items : fallback);
    } catch (err) {
      console.error('Error loading product catalog:', err);
      setCatalog(fallback);
    }
  };

  useEffect(() => {
    if (orders.length > 0) {
      const groups = groupOrdersByDeliveryDate(orders);
      setDeliveryDateGroups(groups);
      // Also re-select when the selected date has no orders left (e.g. its last order was cancelled).
      if (groups.length > 0 && (!selectedDeliveryDate || !groups.some(g => g.date === selectedDeliveryDate))) {
        setSelectedDeliveryDate(groups[0].date);
      }
    }
  }, [orders]);

  // silent: refresh in the background, keeping the current list on screen.
  const fetchOrders = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setError(null);
      
      const response = await fetch('/api/orders');
      const data: OrdersResponse = await response.json();
      
      if (data.success) {
        // Use orders directly from Firebase - they already have stripePaymentStatus
        setOrders(data.orders);
      } else if (!silent) {
        setError('Failed to fetch orders');
      }
    } catch (err) {
      // A failed background refresh keeps the list on screen.
      if (!silent) setError('Error loading orders');
      console.error('Error fetching orders:', err);
    } finally {
      setLoading(false);
    }
  };

  // No Refresh button: the list reloads quietly whenever the POS comes back into
  // view (switching back to the tab or app), so new online orders show up on their own.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchOrders(true);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const groupOrdersByDeliveryDate = (orders: Order[]): DeliveryDateSummary[] => {
    const groups: { [key: string]: DeliveryDateSummary } = {};

    orders.forEach(order => {
      // Helper function to safely parse dates
      const parseDate = (dateString: string): string => {
        
        try {
          // const date = new Date(dateString);
          // // Check if the date is valid
          // if (isNaN(date.getTime())) {
          //   console.warn(`Invalid date format: ${dateString}, using today's date`);
          //   return new Date().toISOString().split('T')[0];
          // }
          return formatDeliveryDate(dateString);
        } catch (error) {
          console.warn(`Error parsing date: ${dateString}, using today's date`, error);
          return new Date().toISOString().split('T')[0];
        }
      };

      // Use delivery_date if available, otherwise use created_at date
      const deliveryDate = parseDate(order.deliveryDate);

      if (!groups[deliveryDate]) {
        groups[deliveryDate] = {
          date: deliveryDate,
          totalOrders: 0,
          totalRevenue: 0,
          breadSummary: {},
          orders: []
        };
      }

      groups[deliveryDate].totalOrders++;
      groups[deliveryDate].totalRevenue += order.amountCollected ?? order.totalAmount;
      groups[deliveryDate].orders.push(order);

      // Aggregate bread quantities
      const items = order.items || order.items || [];
      items.forEach(item => {
        if (!groups[deliveryDate].breadSummary[item.name]) {
          groups[deliveryDate].breadSummary[item.name] = 0;
        }
        groups[deliveryDate].breadSummary[item.name] += item.quantity;
      });
    });

    // Sort by date (newest first)
    return Object.values(groups).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  };

  const formatShortDate = (dateString: string) => {
    try {
      const date = new Date(dateString);
      if (isNaN(date.getTime())) {
        return 'Invalid Date';
      }
      return date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric'
      });
    } catch (error) {
      console.warn(`Error formatting short date: ${dateString}`, error);
      return 'Invalid Date';
    }
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
    }).format(amount);
  };

  const getTotalBreadCount = (breadSummary: { [key: string]: number }) => {
    return Object.values(breadSummary).reduce((total, quantity) => total + quantity, 0);
  };

  const getOrderItems = (order: Order): OrderItem[] => order.items || [];

  // Older orders have no fulfillmentType: they were all deliveries.
  const isPickup = (order: Order) => order.fulfillmentType === 'pickup';

  // Nothing left to do: delivered, and paid (or there was no payment to collect).
  const isCompleted = (order: Order) =>
    order.status === 'delivered' && (isPaid(order) || !canCollectPayment(order));

  // To do first, completed last; within each, deliveries before pickups.
  // Array sort is stable, so orders otherwise keep their current order.
  const sortOrdersForList = (list: Order[]) =>
    [...list].sort(
      (a, b) =>
        Number(isCompleted(a)) - Number(isCompleted(b)) ||
        Number(isPickup(a)) - Number(isPickup(b))
    );

  const toggleExpanded = (orderId: string) =>
    setExpandedOrders(prev => {
      const next = new Set(prev);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });

  // Paid outside Stripe (cash, Venmo…): entered in the POS, payment recorded by hand.
  const isOtherPayment = (order: Order) => order.paymentMethod === 'other';

  const isPaid = (order: Order) =>
    order.stripePaymentStatus === 'succeeded' || order.paymentStatus === 'collected';

  // Card orders need a saved card (or a PaymentIntent) before a payment can be collected.
  const canCollectPayment = (order: Order) =>
    isOtherPayment(order) ||
    Boolean(order.stripePaymentIntentId || (order.stripeCustomerId && order.stripePaymentMethodId));

  const handleOrderCreated = (deliveryDate: string, customerName: string) => {
    setShowNewOrder(false);
    setSelectedDeliveryDate(formatDeliveryDate(deliveryDate));
    setCancelNotice(`Order for ${customerName} was created.`);
    setTimeout(() => setCancelNotice(null), 4000);
    fetchOrders();
  };

  const getLineTotal = (item: OrderItem) => (item.price || 0) * (item.quantity || 0);

  const sumItems = (items: OrderItem[]) =>
    items.reduce((total, item) => total + getLineTotal(item), 0);

  // Once an order has been collected for less than it was placed for, the collected
  // amount is the truth for display and for the delivery date's revenue.
  const getOrderAmount = (order: Order) => order.amountCollected ?? order.totalAmount;

  // Adjustments are applied as a delta against the ordered items rather than by summing
  // the draft, so anything in the total that is not a line item (fees, discounts) survives.
  const getItemsAmount = (order: Order): number => {
    const draft = draftItems[order.id];
    if (!draft) return getOrderAmount(order);
    const delta = sumItems(getOrderItems(order)) - sumItems(draft);
    return Math.max(0, Math.round((order.totalAmount - delta) * 100) / 100);
  };

  const getOverrideAmount = (order: Order): number | null => {
    if (!editingOrders.has(order.id)) return null;
    const raw = amountOverrides[order.id]?.trim();
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : null;
  };

  const getChargeAmount = (order: Order): number =>
    getOverrideAmount(order) ?? getItemsAmount(order);

  const isAdjusted = (order: Order): boolean =>
    Boolean(draftItems[order.id]) &&
    Math.round(getChargeAmount(order) * 100) !== Math.round(order.totalAmount * 100);

  // Items differ from what was ordered (e.g. a swap at the same price).
  const hasItemChanges = (order: Order): boolean => {
    const draft = draftItems[order.id];
    if (!draft) return false;
    const original = getOrderItems(order);
    const kept = draft.filter(item => !item.added || item.quantity > 0);
    return (
      kept.length !== original.length ||
      kept.some((item, i) => item.added || item.quantity !== original[i]?.quantity)
    );
  };

  const isChargeAmountValid = (order: Order): boolean => {
    const amount = getChargeAmount(order);
    // Stripe's minimum charge doesn't apply when nothing goes through Stripe.
    const min = isOtherPayment(order) ? 0 : MIN_CHARGE_AMOUNT;
    return amount >= min && amount <= MAX_CHARGE_AMOUNT;
  };

  const clearAdjustment = (orderId: string) => {
    setDraftItems(prev => {
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
    setAdjustmentReasons(prev => {
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
    setAmountOverrides(prev => {
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
    setEditingOrders(prev => {
      const next = new Set(prev);
      next.delete(orderId);
      return next;
    });
  };

  const toggleAdjustOrder = (order: Order) => {
    if (editingOrders.has(order.id)) {
      clearAdjustment(order.id);
      return;
    }
    setDraftItems(prev => ({
      ...prev,
      [order.id]: getOrderItems(order).map(item => ({ ...item }))
    }));
    setEditingOrders(prev => new Set(prev).add(order.id));
  };

  const setItemQuantity = (order: Order, index: number, quantity: number) => {
    const nextQuantity = Math.max(0, Math.min(MAX_ITEM_QUANTITY, Math.floor(quantity) || 0));

    setDraftItems(prev => {
      const current = prev[order.id] ?? getOrderItems(order).map(item => ({ ...item }));
      return {
        ...prev,
        [order.id]: current.map((item, i) =>
          i === index
            ? { ...item, quantity: nextQuantity, total: (item.price || 0) * nextQuantity }
            : item
        )
      };
    });
  };

  // Add a product from the catalog; if it is already in the order, bump its quantity.
  const addCatalogItem = (order: Order, productId: string) => {
    const product = catalog.find(p => p.id === productId);
    if (!product) return;

    setDraftItems(prev => {
      const current = prev[order.id] ?? getOrderItems(order).map(item => ({ ...item }));
      const existingIndex = current.findIndex(
        item => item.id === product.id || item.name.trim().toLowerCase() === product.name.trim().toLowerCase()
      );
      if (existingIndex >= 0) {
        return {
          ...prev,
          [order.id]: current.map((item, i) => {
            if (i !== existingIndex) return item;
            const quantity = Math.min(MAX_ITEM_QUANTITY, item.quantity + 1);
            return { ...item, quantity, total: (item.price || 0) * quantity };
          })
        };
      }
      return {
        ...prev,
        [order.id]: [
          ...current,
          { id: product.id, name: product.name, price: product.price, quantity: 1, total: product.price, added: true }
        ]
      };
    });
  };

  // Items added during this adjustment are dropped entirely rather than kept at 0.
  const removeItem = (order: Order, index: number) => {
    const item = draftItems[order.id]?.[index];
    if (item?.added) {
      setDraftItems(prev => ({
        ...prev,
        [order.id]: (prev[order.id] ?? []).filter((_, i) => i !== index)
      }));
    } else {
      setItemQuantity(order, index, 0);
    }
  };

  const handleMarkAsDelivered = async (order: Order) => {
    if (deliveringOrders.has(order.id)) return;

    setDeliveringOrders(prev => new Set(prev).add(order.id));
    setDeliveryMessages(prev => ({ ...prev, [order.id]: '' }));

    try {
      const result: Result = await markOrderAsDelivered(order.id);
      
      if (result.success) {
        setDeliveryMessages(prev => ({ 
          ...prev, 
          [order.id]: 'Order marked as delivered successfully!' 
        }));
        
        // Refresh orders to show updated status
        setTimeout(() => {
          fetchOrders();
          setDeliveryMessages(prev => {
            const newMessages = { ...prev };
            delete newMessages[order.id];
            return newMessages;
          });
        }, 2000);
      } else {
        setDeliveryMessages(prev => ({ 
          ...prev, 
          [order.id]: `Error: ${result.error}` 
        }));
      }
    } catch (error) {
      setDeliveryMessages(prev => ({ 
        ...prev, 
        [order.id]: `Error: ${error instanceof Error ? error.message : 'Failed to mark as delivered'}` 
      }));
    } finally {
      setDeliveringOrders(prev => {
        const newSet = new Set(prev);
        newSet.delete(order.id);
        return newSet;
      });
    }
  };

  const handleCapturePayment = async (order: Order) => {
    if (capturingPayments.has(order.id)) return;
    if (isOtherPayment(order)) {
      await handleMarkPaymentCollected(order);
      return;
    }

    // Check if we have the required information for payment capture
    if (!order.stripePaymentIntentId && (!order.stripeCustomerId || !order.stripePaymentMethodId)) {
      setCaptureMessages(prev => ({ 
        ...prev, 
        [order.id]: 'Error: Missing payment information. Cannot capture payment.' 
      }));
      return;
    }

    const chargeAmount = getChargeAmount(order);
    const adjusted = isAdjusted(order);

    if (chargeAmount < MIN_CHARGE_AMOUNT) {
      setCaptureMessages(prev => ({
        ...prev,
        [order.id]: `Error: Amount must be at least ${formatCurrency(MIN_CHARGE_AMOUNT)} to collect a payment.`
      }));
      return;
    }

    if (chargeAmount > MAX_CHARGE_AMOUNT) {
      setCaptureMessages(prev => ({
        ...prev,
        [order.id]: `Error: Amount cannot be more than ${formatCurrency(MAX_CHARGE_AMOUNT)}.`
      }));
      return;
    }

    setCapturingPayments(prev => new Set(prev).add(order.id));
    setCaptureMessages(prev => ({ ...prev, [order.id]: '' }));

    try {
      const result: Result = await capturePayment(
        order.stripePaymentIntentId || undefined,
        order.stripeCustomerId ?? '',
        order.stripePaymentMethodId || undefined,
        chargeAmount,
        order.id,
        adjusted || hasItemChanges(order)
          ? {
              originalAmount: order.totalAmount,
              reason: adjustmentReasons[order.id]?.trim() || undefined,
              items: (draftItems[order.id] ?? [])
                .filter(item => !item.added || item.quantity > 0)
                .map(({ id, name, price, quantity }) => ({
                  id,
                  name,
                  price,
                  quantity
                }))
            }
          : undefined
      );
      
      if (result.success) {
        const captureMessage = adjusted
          ? `Payment of ${formatCurrency(chargeAmount)} captured successfully (order total was ${formatCurrency(order.totalAmount)}).`
          : 'Payment captured successfully!';

        // A collected payment means the customer has the order: mark it delivered too.
        let message = captureMessage;
        if (order.status !== 'delivered') {
          const deliveryResult: Result = await markOrderAsDelivered(order.id);
          message = deliveryResult.success
            ? `${captureMessage} Order marked as delivered.`
            // Starts with "Error" so it shows in red; the payment itself went through.
            : `Error: ${captureMessage} But the order could not be marked as delivered (${deliveryResult.error}). Use Deliver.`;
        }

        setCaptureMessages(prev => ({
          ...prev,
          [order.id]: message
        }));

        // Refresh orders to show updated payment status
        setTimeout(() => {
          clearAdjustment(order.id);
          fetchOrders();
          setCaptureMessages(prev => {
            const newMessages = { ...prev };
            delete newMessages[order.id];
            return newMessages;
          });
        }, 2000);
      } else {
        setCaptureMessages(prev => ({ 
          ...prev, 
          [order.id]: `Error: ${result.error}` 
        }));
      }
    } catch (error) {
      setCaptureMessages(prev => ({ 
        ...prev, 
        [order.id]: `Error: ${error instanceof Error ? error.message : 'Failed to capture payment'}` 
      }));
    } finally {
      setCapturingPayments(prev => {
        const newSet = new Set(prev);
        newSet.delete(order.id);
        return newSet;
      });
    }
  };

  // Orders paid outside Stripe: record the payment (nothing is charged), then mark
  // the order delivered, the same as after a card payment.
  const handleMarkPaymentCollected = async (order: Order) => {
    const amount = getChargeAmount(order);
    const adjusted = isAdjusted(order);
    if (!isChargeAmountValid(order)) {
      setCaptureMessages(prev => ({
        ...prev,
        [order.id]: `Error: Amount must be between ${formatCurrency(0)} and ${formatCurrency(MAX_CHARGE_AMOUNT)}.`
      }));
      return;
    }

    setCapturingPayments(prev => new Set(prev).add(order.id));
    setCaptureMessages(prev => ({ ...prev, [order.id]: '' }));
    try {
      const result: Result = await markPaymentCollected(
        order.id,
        amount,
        adjusted || hasItemChanges(order)
          ? {
              originalAmount: order.totalAmount,
              reason: adjustmentReasons[order.id]?.trim() || undefined,
              items: (draftItems[order.id] ?? [])
                .filter(item => !item.added || item.quantity > 0)
                .map(({ id, name, price, quantity }) => ({ id, name, price, quantity }))
            }
          : undefined
      );
      if (!result.success) {
        setCaptureMessages(prev => ({ ...prev, [order.id]: `Error: ${result.error}` }));
        return;
      }

      const collectedMessage = `Payment of ${formatCurrency(amount)} marked as collected.`;
      let message = collectedMessage;
      if (order.status !== 'delivered') {
        const deliveryResult: Result = await markOrderAsDelivered(order.id);
        message = deliveryResult.success
          ? `${collectedMessage} Order marked as delivered.`
          : `Error: ${collectedMessage} But the order could not be marked as delivered (${deliveryResult.error}). Use Deliver.`;
      }
      setCaptureMessages(prev => ({ ...prev, [order.id]: message }));

      setTimeout(() => {
        clearAdjustment(order.id);
        fetchOrders();
        setCaptureMessages(prev => {
          const next = { ...prev };
          delete next[order.id];
          return next;
        });
      }, 2000);
    } finally {
      setCapturingPayments(prev => {
        const next = new Set(prev);
        next.delete(order.id);
        return next;
      });
    }
  };

  const openCancelDialog = (order: Order) => {
    setCancelError(null);
    setOrderToCancel(order);
  };

  const closeCancelDialog = () => {
    if (cancellingOrder) return;
    setOrderToCancel(null);
    setCancelError(null);
  };

  const handleConfirmCancel = async () => {
    if (!orderToCancel || cancellingOrder) return;
    const order = orderToCancel;

    setCancellingOrder(true);
    setCancelError(null);
    try {
      const result: Result = await cancelOrder(order.id, order.stripePaymentIntentId);
      if (!result.success) {
        setCancelError(result.error || 'Failed to cancel order');
        return;
      }
      clearAdjustment(order.id);
      setOrders(prev => prev.filter(o => o.id !== order.id));
      setOrderToCancel(null);
      setCancelNotice(`Order for ${order.customerName || 'customer'} was cancelled and deleted.`);
      setTimeout(() => setCancelNotice(null), 4000);
    } finally {
      setCancellingOrder(false);
    }
  };

  // Close the dialog with Escape (not while the delete is in flight).
  useEffect(() => {
    if (!orderToCancel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeCancelDialog();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const selectedGroup = deliveryDateGroups.find(group => group.date === selectedDeliveryDate);

  if (loading) {
    return (
      <div className="flex justify-center items-center p-4 sm:p-8">
        <div className="text-lg sm:text-xl font-semibold text-gray-600">Loading orders...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center p-4 sm:p-8">
        <div className="bg-white/90 backdrop-blur-sm p-6 sm:p-8 rounded-2xl shadow-lg border border-gray-200/50 text-center">
          <div className="text-lg sm:text-xl font-semibold text-red-600 mb-4">{error}</div>
          <button
            onClick={() => fetchOrders()}
            className="px-6 py-3 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white font-semibold rounded-xl shadow-lg hover:shadow-xl transition-all duration-200 active:scale-95"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const newOrderDialog = showNewOrder && (
    <NewOrderDialog
      catalog={catalog}
      deliveryDays={deliveryDays}
      onClose={() => setShowNewOrder(false)}
      onCreated={handleOrderCreated}
    />
  );

  const newOrderButton = (
    <button
      onClick={() => setShowNewOrder(true)}
      className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-r from-violet-600 to-violet-700 hover:from-violet-700 hover:to-violet-800 text-white font-semibold rounded-xl text-sm sm:text-base shadow-md hover:shadow-lg transition-all duration-200 active:scale-95 whitespace-nowrap"
    >
      <span aria-hidden="true" className="text-lg leading-none">+</span>
      New order
    </button>
  );

  if (orders.length === 0) {
    return (
      <div className="flex justify-center items-center p-4 sm:p-8">
        <div className="bg-white/90 backdrop-blur-sm p-6 sm:p-8 rounded-2xl shadow-lg border border-gray-200/50 text-center space-y-4">
          <div className="text-lg sm:text-xl font-semibold text-gray-600">No orders found</div>
          {newOrderButton}
        </div>
        {newOrderDialog}
      </div>
    );
  }

  return (
    <div className="flex flex-col lg:flex-row h-full gap-4 sm:gap-5 lg:gap-6">
      {/* Delivery Date Navigation - Mobile: Horizontal scroll, Desktop: Sidebar */}
      <div className="lg:w-64 bg-white/90 backdrop-blur-sm rounded-2xl shadow-lg border border-gray-200/50 p-4 sm:p-5 order-1 lg:order-1">
        <div className="mb-4">{newOrderButton}</div>
        <h3 className="text-lg sm:text-xl font-bold text-gray-900 mb-3">Delivery Dates</h3>
        
        {/* Mobile: Horizontal scrollable list */}
        <div className="lg:hidden overflow-x-auto pb-2">
          <div className="flex space-x-2 min-w-max">
            {deliveryDateGroups.map((group) => (
              <button
                key={group.date}
                onClick={() => setSelectedDeliveryDate(group.date)}
                className={`flex-shrink-0 p-3 sm:p-4 rounded-xl transition-all duration-200 whitespace-nowrap shadow-md hover:shadow-lg active:scale-95 ${
                  selectedDeliveryDate === group.date
                    ? 'bg-gradient-to-r from-blue-600 to-blue-700 text-white shadow-blue-500/30'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200 border border-gray-200/50'
                }`}
              >
                <div className="font-semibold text-sm sm:text-base">{formatShortDate(group.date)}</div>
                <div className="text-xs opacity-75 mt-1">
                  {group.totalOrders} orders • {getTotalBreadCount(group.breadSummary)} bread
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Desktop: Vertical list */}
        <div className="hidden lg:block space-y-2">
          {deliveryDateGroups.map((group) => (
            <button
              key={group.date}
              onClick={() => setSelectedDeliveryDate(group.date)}
              className={`w-full text-left p-3 sm:p-4 rounded-xl transition-all duration-200 shadow-sm hover:shadow-md active:scale-95 ${
                selectedDeliveryDate === group.date
                  ? 'bg-gradient-to-r from-blue-600 to-blue-700 text-white shadow-blue-500/30'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200 border border-gray-200/50'
              }`}
            >
              <div className="font-semibold text-sm sm:text-base">{formatShortDate(group.date)}</div>
              <div className="text-xs sm:text-sm opacity-75 mt-1">
                {group.totalOrders} orders • {getTotalBreadCount(group.breadSummary)} bread • {formatCurrency(group.totalRevenue)}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 order-2 lg:order-2">
        {selectedGroup && (
          <div className="space-y-4 sm:space-y-5 lg:space-y-6">
            {/* Header */}
            <div className="bg-white/90 backdrop-blur-sm p-5 sm:p-6 rounded-2xl shadow-lg border border-gray-200/50">
              <h2 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-900 mb-2">
                {selectedGroup.date}
              </h2>
              <p className="text-sm sm:text-base lg:text-lg text-gray-600">
                {selectedGroup.totalOrders} orders • {getTotalBreadCount(selectedGroup.breadSummary)} bread • {formatCurrency(selectedGroup.totalRevenue)} total revenue
              </p>
            </div>

            {/* Bread Summary: compact rows, most ordered first, in columns so a long list stays short */}
            <div className="bg-white/90 backdrop-blur-sm p-5 sm:p-6 rounded-2xl shadow-lg border border-gray-200/50">
              <div className="flex items-baseline justify-between gap-3 mb-3">
                <h3 className="text-lg sm:text-xl lg:text-2xl font-bold text-gray-900">Bread Summary</h3>
                <span className="text-sm sm:text-base font-semibold text-gray-600">
                  {getTotalBreadCount(selectedGroup.breadSummary)} bread
                </span>
              </div>
              <ul className="columns-1 sm:columns-2 lg:columns-3 gap-x-8">
                {Object.entries(selectedGroup.breadSummary)
                  .filter(([, quantity]) => quantity > 0)
                  .sort(([nameA, a], [nameB, b]) => b - a || nameA.localeCompare(nameB))
                  .map(([breadName, quantity]) => (
                    <li
                      key={breadName}
                      className="break-inside-avoid flex items-center justify-between gap-3 py-1.5 border-b border-gray-100 text-sm sm:text-base"
                    >
                      <span className="text-gray-800 truncate" title={breadName}>{breadName}</span>
                      <span className="shrink-0 min-w-[2.25rem] text-center px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-bold tabular-nums">
                        {quantity}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>

            {/* Delivery Map: hidden until asked for */}
            {showMap ? (
              <div className="space-y-2">
                <div className="flex justify-end">
                  <button
                    onClick={() => setShowMap(false)}
                    className="text-sm font-medium text-gray-600 hover:text-gray-900 hover:underline"
                  >
                    Hide map
                  </button>
                </div>
                <DeliveryMap orders={selectedGroup.orders.filter(o => !isPickup(o))} deliveryDate={selectedGroup.date} />
              </div>
            ) : (
              <button
                onClick={() => setShowMap(true)}
                className="w-full flex items-center justify-between gap-3 px-5 py-3 bg-white/90 rounded-2xl shadow-md border border-gray-200/50 text-left hover:border-blue-300 hover:shadow-lg transition-all"
              >
                <span className="flex items-center gap-2 font-semibold text-gray-800">
                  <span aria-hidden="true">🗺️</span>
                  Show delivery map
                </span>
                <span className="text-sm text-gray-500">
                  {selectedGroup.orders.filter(o => !isPickup(o) && o.address).length} deliveries
                </span>
              </button>
            )}

            {/* Orders List */}
            <div className="bg-white/90 backdrop-blur-sm p-5 sm:p-6 rounded-2xl shadow-lg border border-gray-200/50">
              <h3 className="text-lg sm:text-xl lg:text-2xl font-bold text-gray-900 mb-4 sm:mb-5">
                Orders ({selectedGroup.orders.length})
              </h3>
              {cancelNotice && (
                <div role="status" className="mb-4 px-4 py-3 text-sm text-green-800 bg-green-50 border border-green-200 rounded-xl">
                  {cancelNotice}
                </div>
              )}
              
              <div className="space-y-3 sm:space-y-4">
                {sortOrdersForList(selectedGroup.orders).map((order, index, list) => (
                  <Fragment key={order.id}>
                  {/* Divider before the first completed order */}
                  {isCompleted(order) && (index === 0 || !isCompleted(list[index - 1])) && (
                    <div className="flex items-center gap-3 pt-3 text-sm font-semibold text-gray-500">
                      <span>Completed ({list.filter(isCompleted).length})</span>
                      <span className="flex-1 border-t border-gray-200" />
                    </div>
                  )}

                  {isCompleted(order) && !expandedOrders.has(order.id) ? (
                    /* Completed: one quiet line with the name; click to open the full card */
                    <button
                      onClick={() => toggleExpanded(order.id)}
                      aria-expanded={false}
                      className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl bg-gray-50 border border-gray-200 text-left opacity-80 hover:opacity-100 hover:bg-white transition-all"
                    >
                      <span aria-hidden="true" className="w-6 h-6 shrink-0 flex items-center justify-center rounded-full bg-green-100 text-green-700 text-sm font-bold">✓</span>
                      <span className="flex-1 min-w-0 truncate font-semibold text-gray-700">
                        {order.customerName?.trim() || 'No name provided'}
                      </span>
                      <span className="hidden sm:inline text-sm text-gray-500 whitespace-nowrap">
                        {isPickup(order) ? 'Pickup' : 'Delivery'}
                        {isPaid(order) ? ` · Paid ${formatCurrency(getOrderAmount(order))}` : ''}
                      </span>
                      <span aria-hidden="true" className="text-gray-400">▾</span>
                    </button>
                  ) : (
                  <div
                    className={`backdrop-blur-sm border-2 p-4 sm:p-5 rounded-xl shadow-md hover:shadow-lg hover:scale-[1.01] transition-all duration-200 ${
                      isOtherPayment(order)
                        ? 'bg-violet-50/70 border-dashed border-violet-300'
                        : 'bg-white/80 border-gray-200/50'
                    }`}
                  >
                    {isCompleted(order) && (
                      <button
                        onClick={() => toggleExpanded(order.id)}
                        aria-expanded={true}
                        className="mb-2 -mt-1 text-sm font-medium text-gray-500 hover:text-gray-800 hover:underline"
                      >
                        ▴ Collapse
                      </button>
                    )}
                    <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-3 mb-3">
                      <div className="flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {/* Pickup or delivery, first thing on the card */}
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs sm:text-sm font-bold uppercase tracking-wide rounded-full border ${
                              isPickup(order)
                                ? 'bg-gray-100 text-gray-800 border-gray-300'
                                : 'bg-blue-50 text-blue-700 border-blue-200'
                            }`}
                          >
                            <span aria-hidden="true">{isPickup(order) ? '🛍️' : '🚚'}</span>
                            {isPickup(order) ? 'Pickup' : 'Delivery'}
                          </span>
                          {/* Customer name is the card title: what the person collecting payments looks for */}
                          <h4 className="text-lg lg:text-xl font-bold text-black">
                            {order.customerName?.trim() || 'No name provided'}
                          </h4>
                          {isOtherPayment(order) && (
                            <span
                              title="Paid outside Stripe (cash, Venmo…). Entered in the POS."
                              className="px-2 py-0.5 text-xs font-semibold rounded-full bg-violet-100 text-violet-800 border border-violet-300"
                            >
                              Other payment
                            </span>
                          )}
                        </div>
                        <div className="space-y-1 mt-1">
                          <p className="text-xs lg:text-sm text-gray-500">
                            {order.email || 'No email provided'}
                          </p>
                          {(() => {
                            const href = smsLink(order.phone, orderReadyMessage(order));
                            return href ? (
                              <a
                                href={href}
                                title="Text the customer that their order is ready (opens Messages)"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs lg:text-sm font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 transition-colors"
                              >
                                <span aria-hidden="true">💬</span>
                                {order.phone}
                              </a>
                            ) : (
                              <p className="text-xs lg:text-sm text-gray-500">
                                {order.phone || 'No phone provided'}
                              </p>
                            );
                          })()}
                          <p className="text-xs lg:text-sm text-gray-500">
                            {/* {order.createdAt ? order.createdAt.toLocaleDateString() : 'Unknown'} */}
                          </p>
                        </div>
                      </div>
                      <div className="text-left sm:text-right">
                        {isAdjusted(order) ? (
                          <div className="flex items-center gap-2 sm:justify-end">
                            <span className="text-sm text-gray-400 line-through">
                              {formatCurrency(order.totalAmount)}
                            </span>
                            <p className="text-lg lg:text-xl font-bold text-amber-700">
                              {formatCurrency(getChargeAmount(order))}
                            </p>
                          </div>
                        ) : (
                          <p className="text-lg lg:text-xl font-bold text-black">
                            {formatCurrency(getOrderAmount(order))}
                          </p>
                        )}
                        {order.status && (
                          <span className={`inline-block px-2.5 py-1 text-xs font-semibold rounded-full mt-1 shadow-sm ${
                            order.status === 'delivered' 
                              ? 'bg-gradient-to-r from-green-100 to-green-200 text-green-800 border border-green-300/50' 
                              : 'bg-gradient-to-r from-yellow-100 to-yellow-200 text-yellow-800 border border-yellow-300/50'
                          }`}>
                            delivery:{order.status}
                          </span>
                        )}
                        {(isOtherPayment(order) ? order.paymentStatus : order.stripePaymentStatus) && (
                          <span className={`inline-block px-2.5 py-1 text-xs font-semibold rounded-full mt-1 shadow-sm ${
                            isPaid(order)
                              ? 'bg-gradient-to-r from-green-100 to-green-200 text-green-800 border border-green-300/50' 
                              : 'bg-gradient-to-r from-yellow-100 to-yellow-200 text-yellow-800 border border-yellow-300/50'
                          }`}>
                            payment:{isOtherPayment(order) ? order.paymentStatus : order.stripePaymentStatus}
                          </span>
                        )}
                      </div>
                    </div>
                    
                    {/* Customer note: often important (gate code, allergy, timing), so it stands out */}
                    {order.comments?.trim() && (
                      <div className="mb-3 p-3 sm:p-4 rounded-xl bg-yellow-50 border border-yellow-300 border-l-4 border-l-yellow-500">
                        <h5 className="flex items-center gap-1.5 text-xs sm:text-sm font-bold uppercase tracking-wide text-yellow-900 mb-1">
                          <span aria-hidden="true">📝</span> Customer note
                        </h5>
                        <p className="text-sm sm:text-base text-gray-900 whitespace-pre-line break-words">
                          {order.comments.trim()}
                        </p>
                      </div>
                    )}

                    {/* Delivery Address (pickup orders are collected at the stand) */}
                    {!isPickup(order) && (order.address || order.city || order.zipCode) && (
                      <div className="mb-3 p-3 sm:p-4 bg-gradient-to-br from-gray-50 to-white rounded-xl border border-gray-200/50">
                        <h5 className="text-xs sm:text-sm font-semibold text-gray-700 mb-1">Delivery Address:</h5>
                        <div className="text-xs sm:text-sm text-gray-600">
                          {order.address && <p>{order.address}</p>}
                          {(order.city || order.zipCode) && (
                            <p>
                              {order.city && order.city}
                              {order.city && order.zipCode && ', '}
                              {order.zipCode && order.zipCode}
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                    
                    <div className="space-y-1 lg:space-y-2">
                      {editingOrders.has(order.id) ? (
                        <>
                          {(draftItems[order.id] ?? []).map((item: OrderItem, index) => {
                            const orderedQuantity = item.added ? 0 : getOrderItems(order)[index]?.quantity ?? 0;
                            return (
                              <div key={index} className="flex flex-wrap items-center justify-between gap-2 text-xs lg:text-sm">
                                <span className="flex-1 min-w-[8rem] text-gray-700">
                                  {item.name}
                                  <span className="text-gray-400"> · {formatCurrency(item.price || 0)} ea</span>
                                  {item.added ? (
                                    <span className="text-green-700"> (added)</span>
                                  ) : item.quantity !== orderedQuantity && (
                                    <span className="text-amber-600"> (ordered {orderedQuantity})</span>
                                  )}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setItemQuantity(order, index, item.quantity - 1)}
                                    disabled={item.quantity <= 0}
                                    aria-label={`Decrease ${item.name}`}
                                    className="w-7 h-7 rounded-lg bg-gray-100 text-gray-700 font-bold hover:bg-gray-200 disabled:opacity-40 disabled:cursor-not-allowed transition-all active:scale-95"
                                  >
                                    −
                                  </button>
                                  <input
                                    type="number"
                                    inputMode="numeric"
                                    min={0}
                                    max={MAX_ITEM_QUANTITY}
                                    value={item.quantity}
                                    onChange={(e) => setItemQuantity(order, index, Number(e.target.value))}
                                    aria-label={`Quantity delivered for ${item.name}`}
                                    className="w-12 h-7 text-center text-gray-900 border border-gray-300 rounded-lg"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setItemQuantity(order, index, item.quantity + 1)}
                                    disabled={item.quantity >= MAX_ITEM_QUANTITY}
                                    aria-label={`Increase ${item.name}`}
                                    className="w-7 h-7 rounded-lg bg-gray-100 text-gray-700 font-bold hover:bg-gray-200 disabled:opacity-40 disabled:cursor-not-allowed transition-all active:scale-95"
                                  >
                                    +
                                  </button>
                                  <span className="w-16 text-right text-gray-600">
                                    {formatCurrency(getLineTotal(item))}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => removeItem(order, index)}
                                    disabled={!item.added && item.quantity === 0}
                                    title={item.added ? 'Remove this added item' : 'Sold out — remove from this delivery'}
                                    aria-label={`Remove ${item.name} from this delivery`}
                                    className="w-7 h-7 rounded-lg text-red-600 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed transition-all active:scale-95"
                                  >
                                    ✕
                                  </button>
                                </div>
                              </div>
                            );
                          })}

                          {catalog.length > 0 && (
                            <select
                              value=""
                              onChange={(e) => addCatalogItem(order, e.target.value)}
                              aria-label="Add an item to this order"
                              className="w-full mt-1 px-3 py-2 text-xs lg:text-sm text-gray-900 bg-white border border-dashed border-gray-300 rounded-lg"
                            >
                              <option value="">+ Add item…</option>
                              {catalog.map(product => (
                                <option key={product.id} value={product.id}>
                                  {product.name} · {formatCurrency(product.price)}
                                </option>
                              ))}
                            </select>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 mt-1 border-t border-gray-200 text-sm font-semibold text-gray-900">
                            <label htmlFor={`amount-${order.id}`}>Amount to collect</label>
                            <div className="flex items-center gap-2">
                              {getOverrideAmount(order) !== null && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAmountOverrides(prev => {
                                      const next = { ...prev };
                                      delete next[order.id];
                                      return next;
                                    })
                                  }
                                  title="Go back to the amount computed from the items"
                                  className="text-xs font-normal text-blue-600 hover:underline"
                                >
                                  Use items total ({formatCurrency(getItemsAmount(order))})
                                </button>
                              )}
                              <div className="flex items-center border border-gray-300 rounded-lg px-2 h-8 bg-white">
                                <span className="text-gray-500">$</span>
                                <input
                                  id={`amount-${order.id}`}
                                  type="number"
                                  inputMode="decimal"
                                  min={0}
                                  step="0.01"
                                  value={amountOverrides[order.id] ?? getItemsAmount(order).toFixed(2)}
                                  onChange={(e) =>
                                    setAmountOverrides(prev => ({ ...prev, [order.id]: e.target.value }))
                                  }
                                  className="w-20 text-right text-gray-900 outline-none"
                                />
                              </div>
                            </div>
                          </div>

                          {getChargeAmount(order) > order.totalAmount && getChargeAmount(order) <= MAX_CHARGE_AMOUNT && (
                            <p className="mt-1 text-xs text-amber-700">
                              This is {formatCurrency(getChargeAmount(order) - order.totalAmount)} more than the order total of {formatCurrency(order.totalAmount)}. Make sure the customer agreed to the extra charge.
                            </p>
                          )}
                          {getChargeAmount(order) > MAX_CHARGE_AMOUNT && (
                            <p className="mt-1 text-xs text-red-600">
                              Amount cannot be more than {formatCurrency(MAX_CHARGE_AMOUNT)}.
                            </p>
                          )}

                          <input
                            type="text"
                            value={adjustmentReasons[order.id] ?? ''}
                            onChange={(e) =>
                              setAdjustmentReasons(prev => ({ ...prev, [order.id]: e.target.value }))
                            }
                            maxLength={500}
                            placeholder="Reason (optional) — e.g. sourdough sold out, added a rosemary"
                            className="w-full mt-2 px-3 py-2 text-xs lg:text-sm text-gray-900 placeholder-gray-400 border border-gray-300 rounded-lg"
                          />

                          {!isOtherPayment(order) && getChargeAmount(order) < MIN_CHARGE_AMOUNT && (
                            <p className="mt-1 text-xs text-amber-700">
                              Below the {formatCurrency(MIN_CHARGE_AMOUNT)} minimum charge — mark the order as delivered without collecting a payment.
                            </p>
                          )}
                        </>
                      ) : (
                        getOrderItems(order).map((item: OrderItem, index) => (
                          <div key={index} className="flex justify-between text-xs lg:text-sm">
                            <span className="text-gray-700">
                              {item.name} x{item.quantity}
                            </span>
                            <span className="text-gray-600">
                              {formatCurrency(getLineTotal(item))}
                            </span>
                          </div>
                        ))
                      )}
                      
                    </div>

                    {/* Payment and Delivery Actions */}
                    <div className="mt-4 pt-3 border-t border-gray-200">
                      <div className="space-y-3">
                        {/* Messages */}
                        <div className="space-y-1">
                          {deliveryMessages[order.id] && (
                            <div className={`text-sm ${
                              deliveryMessages[order.id].startsWith('Error') 
                                ? 'text-red-600' 
                                : 'text-green-600'
                            }`}>
                              {deliveryMessages[order.id]}
                            </div>
                          )}
                          {captureMessages[order.id] && (
                            <div className={`text-sm ${
                              captureMessages[order.id].startsWith('Error') 
                                ? 'text-red-600' 
                                : 'text-green-600'
                            }`}>
                              {captureMessages[order.id]}
                            </div>
                          )}
                        </div>

                        {/* Main action: collect the payment (the one big button). Orders that
                            can't be collected (card order with no saved card) get Mark delivered instead. */}
                        {canCollectPayment(order) ? (
                          isPaid(order) ? (
                            <div className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-green-50 border border-green-200 text-green-800 text-base sm:text-lg font-semibold">
                              <span aria-hidden="true">✓</span>
                              Paid {formatCurrency(getOrderAmount(order))}
                            </div>
                          ) : (
                            <button
                              onClick={() => handleCapturePayment(order)}
                              disabled={capturingPayments.has(order.id) || !isChargeAmountValid(order)}
                              className={`w-full flex items-center justify-center gap-2 px-4 py-3 sm:py-3.5 rounded-xl text-base sm:text-lg font-semibold transition-all duration-200 active:scale-[0.98] shadow-md hover:shadow-lg ${
                                !isChargeAmountValid(order)
                                  ? 'bg-gray-100 text-gray-500 cursor-not-allowed shadow-none'
                                  : capturingPayments.has(order.id)
                                  ? 'bg-blue-300 text-white cursor-not-allowed'
                                  : isAdjusted(order)
                                  ? 'bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white'
                                  : isOtherPayment(order)
                                  ? 'bg-gradient-to-r from-violet-600 to-violet-700 hover:from-violet-700 hover:to-violet-800 text-white'
                                  : 'bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white'
                              }`}
                            >
                              {capturingPayments.has(order.id) ? (
                                <>
                                  <Spinner />
                                  {isOtherPayment(order) ? 'Saving…' : 'Capturing…'}
                                </>
                              ) : isOtherPayment(order) ? (
                                `Payment collected · ${formatCurrency(getChargeAmount(order))}`
                              ) : (
                                <>
                                  <span aria-hidden="true">💳</span>
                                  Collect {formatCurrency(getChargeAmount(order))}
                                </>
                              )}
                            </button>
                          )
                        ) : order.status === 'delivered' ? (
                          <div className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-green-50 border border-green-200 text-green-800 text-base sm:text-lg font-semibold">
                            <span aria-hidden="true">✓</span> Delivered
                          </div>
                        ) : (
                          <button
                            onClick={() => handleMarkAsDelivered(order)}
                            disabled={deliveringOrders.has(order.id)}
                            className={`w-full flex items-center justify-center gap-2 px-4 py-3 sm:py-3.5 rounded-xl text-base sm:text-lg font-semibold transition-all duration-200 active:scale-[0.98] shadow-md hover:shadow-lg ${
                              deliveringOrders.has(order.id)
                                ? 'bg-green-300 text-white cursor-not-allowed'
                                : 'bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white'
                            }`}
                          >
                            {deliveringOrders.has(order.id) ? <><Spinner /> Processing…</> : '✓ Mark delivered'}
                          </button>
                        )}

                        {/* Secondary actions: small and quiet */}
                        <div className="flex flex-wrap items-center gap-2">
                          {canCollectPayment(order) && !isPaid(order) && (
                            <button
                              onClick={() => toggleAdjustOrder(order)}
                              disabled={capturingPayments.has(order.id)}
                              className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed ${
                                editingOrders.has(order.id)
                                  ? 'bg-gray-200 text-gray-800 border-gray-300 hover:bg-gray-300'
                                  : 'bg-white text-amber-700 border-amber-300 hover:bg-amber-50'
                              }`}
                            >
                              {editingOrders.has(order.id) ? 'Cancel adjustment' : '✎ Adjust'}
                            </button>
                          )}

                          {canCollectPayment(order) && (
                            order.status === 'delivered' ? (
                              <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium text-green-800 bg-green-50 border border-green-200">
                                ✓ Delivered
                              </span>
                            ) : (
                              <button
                                onClick={() => handleMarkAsDelivered(order)}
                                disabled={deliveringOrders.has(order.id)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium bg-white text-green-700 border border-green-300 hover:bg-green-50 transition-colors active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                              >
                                {deliveringOrders.has(order.id) ? <><Spinner /> Saving…</> : '✓ Mark delivered'}
                              </button>
                            )
                          )}

                          {/* Cancel: destructive and rare, so plain text, kept apart. Paid orders can't be deleted. */}
                          {!isPaid(order) && (
                            <button
                              onClick={() => openCancelDialog(order)}
                              disabled={capturingPayments.has(order.id)}
                              title="Permanently delete this order"
                              className="ml-auto px-2 py-1.5 text-sm font-medium text-red-600 hover:text-red-700 hover:underline disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              Cancel order
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                  )}
                  </Fragment>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {newOrderDialog}

      {/* Cancel order confirmation */}
      {orderToCancel && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          onClick={closeCancelDialog}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="cancel-order-title"
            aria-describedby="cancel-order-description"
            className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="cancel-order-title" className="text-xl font-bold text-gray-900 mb-3">
              Cancel and permanently delete this order?
            </h3>

            <div className="mb-4 p-3 bg-gray-50 border border-gray-200 rounded-xl text-sm text-gray-700 space-y-1">
              <p className="font-semibold text-gray-900">{orderToCancel.customerName || 'No name provided'}</p>
              {orderToCancel.email && <p>{orderToCancel.email}</p>}
              <p>{formatShortDate(orderToCancel.deliveryDate)} · {formatCurrency(getOrderAmount(orderToCancel))}</p>
              <ul className="pt-1">
                {getOrderItems(orderToCancel).map((item, index) => (
                  <li key={index}>{item.name} x{item.quantity}</li>
                ))}
              </ul>
            </div>

            <div id="cancel-order-description" className="mb-5 p-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-800 space-y-1">
              <p className="font-semibold">This order will be permanently deleted. This cannot be undone.</p>
              <p>It will disappear from the POS and its bread will no longer count in the bread summary.</p>
              <p>The customer will not be charged and will not be notified. Let them know yourself if needed.</p>
            </div>

            {cancelError && (
              <p className="mb-4 text-sm text-red-600">Error: {cancelError}</p>
            )}

            <div className="flex flex-col-reverse sm:flex-row gap-2 sm:gap-3 sm:justify-end">
              <button
                type="button"
                autoFocus
                onClick={closeCancelDialog}
                disabled={cancellingOrder}
                className="px-4 py-2.5 rounded-xl text-sm sm:text-base font-semibold bg-gray-100 text-gray-800 hover:bg-gray-200 disabled:opacity-50 transition-all active:scale-95"
              >
                Keep order
              </button>
              <button
                type="button"
                onClick={handleConfirmCancel}
                disabled={cancellingOrder}
                className="px-4 py-2.5 rounded-xl text-sm sm:text-base font-semibold text-white bg-red-600 hover:bg-red-700 disabled:bg-red-300 disabled:cursor-not-allowed transition-all active:scale-95 shadow-md"
              >
                {cancellingOrder ? 'Deleting…' : 'Yes, delete order permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
