import { NextResponse, NextRequest } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/config/authOptions";
import { ordersApiHeaders } from "@/lib/ordersApi";

export async function POST(req: NextRequest) {
  // Only signed-in POS users.
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  try {
    const { orderId, status } = await req.json();
    
    if (!orderId) {
      return NextResponse.json(
        { error: 'Order ID is required' },
        { status: 400 }
      );
    }

    if (!status) {
      return NextResponse.json(
        { error: 'Status is required' },
        { status: 400 }
      );
    }

    // Update the order status in Firebase
    const apiGatewayUrl = process.env.SERVICE_ORDERS_MGT_API_URL ;
    if (!apiGatewayUrl) {
        return NextResponse.json(
          { error: 'Orders API URL not configured' },
          { status: 500 }
        );
    }
    // Update order from the AWS API Gateway
    const response = await fetch(`${apiGatewayUrl}/orders`, {
        method: 'PUT',
        headers: ordersApiHeaders(),
        body: JSON.stringify({ orderId, status }),
    });

    if (!response.ok) {
        throw new Error(`Failed to fetch orders: ${response.statusText}`);
    }

    const data = await response.json();
    
    return NextResponse.json(data);
    
  } catch (error) {
    console.error('Error updating order status:', error);
    return NextResponse.json(
      { error: 'Failed to update order status' },
      { status: 500 }
    );
  }
} 