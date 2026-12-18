"use client";

import { useEffect, useMemo, useState } from 'react';
import { createOtherPaymentOrder } from '@/lib/deliveryService';

export interface NewOrderCatalogItem {
  id: string;
  name: string;
  price: number;
}

interface NewOrderDialogProps {
  catalog: NewOrderCatalogItem[];
  /** Days the bakery delivers, e.g. ['Wednesday', 'Friday'], to preselect the next one. */
  deliveryDays: string[];
  onClose: () => void;
  /** Called after the order is saved, with its date (YYYY-MM-DD). */
  onCreated: (deliveryDate: string, customerName: string) => void;
}

const MAX_QUANTITY = 50;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const toDateInput = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

// Next delivery day after today (today itself if none is configured).
const nextDeliveryDate = (deliveryDays: string[]): string => {
  const days = new Set(deliveryDays.map(d => d.toLowerCase()));
  const date = new Date();
  if (days.size === 0) return toDateInput(date);
  for (let i = 1; i <= 7; i++) {
    date.setDate(date.getDate() + 1);
    if (days.has(WEEKDAYS[date.getDay()].toLowerCase())) return toDateInput(date);
  }
  return toDateInput(new Date());
};

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);

const inputClass =
  'w-full px-3 py-2 text-sm text-gray-900 placeholder-gray-400 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-400';

export default function NewOrderDialog({ catalog, deliveryDays, onClose, onCreated }: NewOrderDialogProps) {
  const [customerName, setCustomerName] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [deliveryDate, setDeliveryDate] = useState(() => nextDeliveryDate(deliveryDays));
  const [fulfillmentType, setFulfillmentType] = useState<'pickup' | 'delivery'>('pickup');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('Portland');
  const [zipCode, setZipCode] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [comments, setComments] = useState('');
  const [alreadyPaid, setAlreadyPaid] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const total = useMemo(
    () => catalog.reduce((sum, bread) => sum + bread.price * (quantities[bread.id] || 0), 0),
    [catalog, quantities]
  );
  const breadCount = Object.values(quantities).reduce((sum, q) => sum + q, 0);

  const setQuantity = (id: string, quantity: number) =>
    setQuantities(prev => ({ ...prev, [id]: Math.max(0, Math.min(MAX_QUANTITY, Math.floor(quantity) || 0)) }));

  // Close with Escape (not while saving).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving]);

  const validate = (): string | null => {
    if (!customerName.trim()) return 'Enter the customer name.';
    if (breadCount === 0) return 'Add at least one bread.';
    if (!deliveryDate) return 'Pick a date.';
    if (fulfillmentType === 'delivery' && (!address.trim() || !zipCode.trim())) {
      return 'Enter the delivery address and ZIP code.';
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    const result = await createOtherPaymentOrder({
      customerName: customerName.trim(),
      items: Object.entries(quantities)
        .filter(([, quantity]) => quantity > 0)
        .map(([id, quantity]) => ({ id, quantity })),
      deliveryDate,
      fulfillmentType,
      ...(fulfillmentType === 'delivery'
        ? { address: address.trim(), city: city.trim(), zipCode: zipCode.trim() }
        : {}),
      phone: phone.trim() || undefined,
      email: email.trim() || undefined,
      comments: comments.trim() || undefined,
      alreadyPaid,
    });
    setSaving(false);
    if (!result.success) {
      setError(result.error || 'Failed to create order');
      return;
    }
    onCreated(deliveryDate, customerName.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/50"
      onClick={() => !saving && onClose()}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-order-title"
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 sm:p-6 space-y-5"
      >
        <div>
          <h3 id="new-order-title" className="text-xl font-bold text-gray-900">New order</h3>
          <p className="text-sm text-gray-500 mt-1">
            For orders paid another way (cash, Venmo…). No card is charged and no email is sent.
          </p>
        </div>

        <div>
          <label htmlFor="new-order-name" className="block text-sm font-semibold text-gray-700 mb-1">Customer name</label>
          <input
            id="new-order-name"
            autoFocus
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            maxLength={200}
            className={inputClass}
          />
        </div>

        <fieldset>
          <legend className="block text-sm font-semibold text-gray-700 mb-2">Breads</legend>
          {catalog.length === 0 ? (
            <p className="text-sm text-gray-500">Loading the bread list…</p>
          ) : (
            <div className="space-y-1.5">
              {catalog.map(bread => {
                const quantity = quantities[bread.id] || 0;
                return (
                  <div
                    key={bread.id}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-sm ${
                      quantity > 0 ? 'border-violet-300 bg-violet-50' : 'border-gray-200'
                    }`}
                  >
                    <span className="flex-1 text-gray-800">
                      {bread.name}
                      <span className="text-gray-400"> · {formatCurrency(bread.price)}</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setQuantity(bread.id, quantity - 1)}
                        disabled={quantity <= 0}
                        aria-label={`Decrease ${bread.name}`}
                        className="w-8 h-8 rounded-lg bg-gray-100 text-gray-700 font-bold hover:bg-gray-200 disabled:opacity-40 disabled:cursor-not-allowed active:scale-95"
                      >
                        −
                      </button>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={MAX_QUANTITY}
                        value={quantity}
                        onChange={(e) => setQuantity(bread.id, Number(e.target.value))}
                        aria-label={`Quantity of ${bread.name}`}
                        className="w-12 h-8 text-center text-gray-900 border border-gray-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => setQuantity(bread.id, quantity + 1)}
                        disabled={quantity >= MAX_QUANTITY}
                        aria-label={`Increase ${bread.name}`}
                        className="w-8 h-8 rounded-lg bg-gray-100 text-gray-700 font-bold hover:bg-gray-200 disabled:opacity-40 disabled:cursor-not-allowed active:scale-95"
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <div className="flex justify-between mt-2 text-sm font-semibold text-gray-900">
            <span>{breadCount} bread</span>
            <span>Total {formatCurrency(total)}</span>
          </div>
        </fieldset>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="new-order-date" className="block text-sm font-semibold text-gray-700 mb-1">Date</label>
            <input
              id="new-order-date"
              type="date"
              value={deliveryDate}
              onChange={(e) => setDeliveryDate(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <span className="block text-sm font-semibold text-gray-700 mb-1">Fulfillment</span>
            <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-lg" role="radiogroup" aria-label="Pickup or delivery">
              {(['pickup', 'delivery'] as const).map(type => (
                <button
                  key={type}
                  type="button"
                  role="radio"
                  aria-checked={fulfillmentType === type}
                  onClick={() => setFulfillmentType(type)}
                  className={`py-1.5 rounded-md text-sm font-semibold transition-all ${
                    fulfillmentType === type ? 'bg-white text-gray-900 shadow' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  {type === 'pickup' ? 'Pickup' : 'Delivery'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {fulfillmentType === 'pickup' ? (
          <p className="text-sm text-gray-500 -mt-2">Picked up at the bread stand, 55 NE Holman Street.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 -mt-1">
            <input
              aria-label="Street address"
              placeholder="Street address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              maxLength={500}
              className={`${inputClass} sm:col-span-6`}
            />
            <input
              aria-label="City"
              placeholder="City"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              maxLength={100}
              className={`${inputClass} sm:col-span-4`}
            />
            <input
              aria-label="ZIP code"
              placeholder="ZIP"
              inputMode="numeric"
              value={zipCode}
              onChange={(e) => setZipCode(e.target.value)}
              maxLength={20}
              className={`${inputClass} sm:col-span-2`}
            />
          </div>
        )}

        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-gray-700">Phone, email and notes (optional)</summary>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
            <input aria-label="Phone" placeholder="Phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} className={inputClass} />
            <input aria-label="Email" placeholder="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} className={inputClass} />
            <textarea aria-label="Notes" placeholder="Notes" value={comments} onChange={(e) => setComments(e.target.value)} maxLength={5000} rows={2} className={`${inputClass} sm:col-span-2`} />
          </div>
        </details>

        <label className="flex items-start gap-3 p-3 rounded-lg border border-gray-200 cursor-pointer">
          <input
            type="checkbox"
            checked={alreadyPaid}
            onChange={(e) => setAlreadyPaid(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-violet-600"
          />
          <span className="text-sm">
            <span className="font-semibold text-gray-900">Already paid</span>
            <span className="block text-gray-500">The customer has paid (e.g. Venmo in advance). The order is saved as payment collected.</span>
          </span>
        </label>

        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

        <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2.5 rounded-xl text-sm font-semibold bg-gray-100 text-gray-800 hover:bg-gray-200 disabled:opacity-50 active:scale-95"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2.5 rounded-xl text-sm font-semibold text-white bg-violet-600 hover:bg-violet-700 disabled:bg-violet-300 disabled:cursor-not-allowed active:scale-95 shadow-md"
          >
            {saving ? 'Saving…' : `Create order · ${formatCurrency(total)}`}
          </button>
        </div>
      </form>
    </div>
  );
}
