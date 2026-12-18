import { NextResponse, NextRequest } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/config/authOptions";
import { ordersApiHeaders } from "@/lib/ordersApi";

/**
 * Create an order paid outside Stripe (cash, Venmo, ...) from the POS "New order" form.
 * The orders API prices the items from config.json and stores it with paymentMethod 'other'.
 * No email or Slack message is sent.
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

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  try {
    const response = await fetch(`${apiGatewayUrl}/orders`, {
      method: "POST",
      headers: ordersApiHeaders(),
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      // 4xx messages are meant for the user (missing field, unknown bread, ...).
      return NextResponse.json(
        { error: data.error || data.message || `Orders API returned ${response.status}` },
        { status: response.status }
      );
    }
    console.log("Manual order created", { orderId: data.order?.id, by: session.user?.email });
    return NextResponse.json({ success: true, order: data.order }, { status: 201 });
  } catch (error) {
    console.error("Error creating order:", error);
    return NextResponse.json({ error: "Failed to create order" }, { status: 500 });
  }
}
