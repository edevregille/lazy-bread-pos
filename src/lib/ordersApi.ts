/**
 * Headers for server-side calls to the orders API (SERVICE_ORDERS_MGT_API_URL).
 * The API rejects requests without the shared key, set as ORDERS_API_KEY by the
 * backend deploy workflow. Server-only: never import this in client components.
 */
export function ordersApiHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-internal-key": process.env.ORDERS_API_KEY || "",
  };
}
