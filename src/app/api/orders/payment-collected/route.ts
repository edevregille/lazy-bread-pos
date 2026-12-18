import { NextResponse, NextRequest } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/config/authOptions";
import { ordersApiHeaders } from "@/lib/ordersApi";

/**
 * Record that an order paid outside Stripe (paymentMethod 'other') has been paid.
 * Nothing is charged: this only updates the order. Accepts the same optional
 * adjustment fields as /api/stripe/capture-payment.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const apiGatewayUrl = process.env.SERVICE_ORDERS_MGT_API_URL;
  if (!apiGatewayUrl) {
    return NextResponse.json({ error: "Orders API URL not configured" }, { status: 500 });
  }

  let body: {
    orderId?: unknown;
    amount?: unknown;
    originalAmount?: unknown;
    adjustmentReason?: unknown;
    adjustedItems?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (typeof body.orderId !== "string" || !body.orderId) {
    return NextResponse.json({ error: "Order ID is required" }, { status: 400 });
  }

  try {
    const response = await fetch(`${apiGatewayUrl}/orders`, {
      method: "PUT",
      headers: ordersApiHeaders(),
      body: JSON.stringify({
        action: "markPaymentCollected",
        orderId: body.orderId,
        amountCollected: body.amount,
        originalAmount: body.originalAmount,
        adjustmentReason: body.adjustmentReason,
        adjustedItems: body.adjustedItems,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return NextResponse.json(
        { error: data.error || data.message || `Orders API returned ${response.status}` },
        { status: response.status }
      );
    }
    console.log("Payment marked as collected", { orderId: body.orderId, by: session.user?.email });
    return NextResponse.json({ success: true, order: data.order });
  } catch (error) {
    console.error("Error marking payment as collected:", error);
    return NextResponse.json({ error: "Failed to mark payment as collected" }, { status: 500 });
  }
}
