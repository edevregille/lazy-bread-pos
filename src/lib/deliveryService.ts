export interface Result {
  success: boolean;
  error?: string;
  paymentIntentStatus?: string;
}

export interface AdjustedItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
}

export interface PaymentAdjustment {
  originalAmount: number;
  reason?: string;
  items?: AdjustedItem[];
}

export const formatDeliveryDate = (dateString: string): string => {
  // Convert the ISO date string to a PST date
  const pstDate = new Date(dateString + 'T00:00:00-08:00'); // Force PST timezone  
  // Format the date in PST timezone
  const options: Intl.DateTimeFormatOptions = { 
    weekday: 'long', 
    year: 'numeric', 
    month: 'long', 
    day: 'numeric',
    timeZone: 'America/Los_Angeles'
  };
  
  return pstDate.toLocaleDateString('en-US', options) + ' (PST)';
};

export const markOrderAsDelivered = async (orderId: string): Promise<Result> => {
  
    try {
      const statusResponse = await fetch('/api/orders/update-status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ orderId, status: 'delivered' }),
      });

      if (!statusResponse.ok) {
        const errorData = await statusResponse.json();
        throw new Error(`Status update failed: ${errorData.error}`);
      }

      const statusResult = await statusResponse.json();
      if (statusResult.success) {
        return {
          success: true
        };
      } else {
        throw new Error('Status update was not successful');
      }
    } catch (error) {
      console.error('Error updating order status:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to update order status'
      };
    }
}; 

export const capturePayment = async (
  paymentIntentId: string | undefined,
  customerId: string,
  paymentMethodId: string | undefined,
  amount: number,
  orderId: string,
  adjustment?: PaymentAdjustment
): Promise<Result> => {
    
    try {
        const captureResponse = await fetch('/api/stripe/capture-payment', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              paymentIntentId,
              customerId,
              paymentMethodId,
              amount,
              orderId,
              originalAmount: adjustment?.originalAmount,
              adjustmentReason: adjustment?.reason,
              adjustedItems: adjustment?.items,
            }),
        });

        if (!captureResponse.ok) {
            const errorData = await captureResponse.json();
            throw new Error(`Payment capture failed: ${errorData.error || errorData.message}`);
        }

        const captureResult = await captureResponse.json();
        if (captureResult.success) {
            return {
                success: true,
                paymentIntentStatus: captureResult.paymentIntent.status,
            };
        } else {
            throw new Error('Payment capture was not successful');
        }
    } catch (error) {
        console.error('Error capturing payment:', error);
        return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to capture payment'
        };
    }
      
};  

// Cancel an order the customer no longer wants: permanently deletes it (and releases any
// uncaptured card hold). See /api/orders/cancel.
export const cancelOrder = async (
  orderId: string,
  stripePaymentIntentId?: string | null
): Promise<Result> => {
  try {
    const response = await fetch('/api/orders/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId, stripePaymentIntentId: stripePaymentIntentId || undefined }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Failed to cancel order');
    }
    return { success: true };
  } catch (error) {
    console.error('Error cancelling order:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to cancel order',
    };
  }
};

export interface NewOrderInput {
  customerName: string;
  items: Array<{ id: string; quantity: number }>;
  deliveryDate: string; // YYYY-MM-DD
  fulfillmentType: 'pickup' | 'delivery';
  address?: string;
  city?: string;
  zipCode?: string;
  phone?: string;
  email?: string;
  comments?: string;
  alreadyPaid: boolean;
}

// Create an order paid outside Stripe (cash, Venmo, ...). See /api/orders/create.
export const createOtherPaymentOrder = async (input: NewOrderInput): Promise<Result> => {
  try {
    const response = await fetch('/api/orders/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Failed to create order');
    }
    return { success: true };
  } catch (error) {
    console.error('Error creating order:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to create order',
    };
  }
};

// Record the payment of an order paid outside Stripe. Nothing is charged.
export const markPaymentCollected = async (
  orderId: string,
  amount: number,
  adjustment?: PaymentAdjustment
): Promise<Result> => {
  try {
    const response = await fetch('/api/orders/payment-collected', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderId,
        amount,
        originalAmount: adjustment?.originalAmount,
        adjustmentReason: adjustment?.reason,
        adjustedItems: adjustment?.items,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Failed to mark payment as collected');
    }
    return { success: true };
  } catch (error) {
    console.error('Error marking payment as collected:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to mark payment as collected',
    };
  }
};
