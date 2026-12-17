import { NextResponse } from 'next/server';
import { getOrder } from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ orderId: string }> }
) {
  const { orderId } = await context.params;
  const order = getOrder(orderId);
  if (!order) {
    return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  }

  return NextResponse.json(
    {
      order_id: order.orderId,
      payment_status: order.paymentStatus,
      total: order.totals.total,
      payloom_reference: order.payloomReference,
      utr: order.utr,
      payer_name: order.payerName,
      upi_app: order.upiApp,
      receipt_url: order.receiptUrl,
      updated_at: order.updatedAt,
    },
    {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    }
  );
}
