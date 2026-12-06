import { NextRequest, NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { isPaidPlan, planForPriceId, verifyWebhook } from '@/lib/stripe';
import { createAdminClient, hasAdminClient } from '@/lib/supabase/admin';
import { env } from '@/lib/env';

/**
 * Stripe → plan changes. Every event must carry a valid Stripe signature;
 * without STRIPE_WEBHOOK_SECRET nothing is accepted (otherwise anyone could
 * post a fake "payment completed" event and upgrade themselves for free).
 *
 * Subscribe the endpoint to: checkout.session.completed,
 * customer.subscription.updated, customer.subscription.deleted.
 */
export async function POST(req: NextRequest) {
  const webhookSecret = env("STRIPE_WEBHOOK_SECRET");
  if (!webhookSecret || !hasAdminClient()) {
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 });
  }

  const body = await req.text();
  const signature = req.headers.get('stripe-signature');
  if (!signature) return NextResponse.json({ error: 'Missing signature' }, { status: 400 });

  let event: Stripe.Event;
  try {
    event = await verifyWebhook(body, signature, webhookSecret);
  } catch (err) {
    console.error('Stripe webhook signature verification failed:', err);
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  const supabaseAdmin = createAdminClient();
  const customerIdOf = (customer: string | Stripe.Customer | Stripe.DeletedCustomer | null) =>
    typeof customer === 'string' ? customer : customer?.id ?? null;

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        const userId = session.metadata?.userId || session.client_reference_id;
        const plan = session.metadata?.planTarget;
        const paid = session.payment_status === 'paid' || session.payment_status === 'no_payment_required';
        if (session.mode === 'subscription' && userId && isPaidPlan(plan) && paid) {
          const { error } = await supabaseAdmin
            .from('users')
            .update({
              plan,
              stripe_customer_id: customerIdOf(session.customer),
              stripe_subscription_id: typeof session.subscription === 'string' ? session.subscription : session.subscription?.id,
              updated_at: new Date().toISOString(),
            })
            .eq('id', userId);
          if (error) throw error;
        }
        break;
      }

      case 'customer.subscription.updated': {
        const subscription = event.data.object as Stripe.Subscription;
        const customerId = customerIdOf(subscription.customer);
        const plan = planForPriceId(subscription.items.data[0]?.price?.id);

        if ((subscription.status === 'active' || subscription.status === 'trialing') && plan) {
          // Plan switched in the billing portal (or renewed).
          const { error } = await supabaseAdmin
            .from('users')
            .update({ plan, stripe_subscription_id: subscription.id, updated_at: new Date().toISOString() })
            .eq('stripe_customer_id', customerId);
          if (error) throw error;
        } else if (['canceled', 'unpaid', 'incomplete_expired'].includes(subscription.status)) {
          await downgradeIfCurrent(supabaseAdmin, customerId, subscription.id);
        }
        break;
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription;
        await downgradeIfCurrent(supabaseAdmin, customerIdOf(subscription.customer), subscription.id);
        break;
      }

      default:
        break;
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error('Webhook handler database update error:', err);
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}

/**
 * Back to Free — but only if this is the subscription the user is on now, so
 * an old subscription ending can never undo a newer upgrade.
 */
async function downgradeIfCurrent(
  supabaseAdmin: ReturnType<typeof createAdminClient>,
  customerId: string | null,
  subscriptionId: string,
) {
  if (!customerId) return;
  const { error } = await supabaseAdmin
    .from('users')
    .update({ plan: 'free', stripe_subscription_id: null, updated_at: new Date().toISOString() })
    .eq('stripe_customer_id', customerId)
    .eq('stripe_subscription_id', subscriptionId);
  if (error) throw error;
}
