import { NextRequest, NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { errorMessage, getRequestUser, jsonError, readJson } from '@/lib/api';
import { getStripe, isPaidPlan, isStripeConfigured, priceIdFor, managedPaymentsEnabled } from '@/lib/stripe';
import { createAdminClient, hasAdminClient } from '@/lib/supabase/admin';

/**
 * Starts a plan change.
 * - Free users get a Stripe Checkout page for the plan they picked.
 * - Users who already pay are sent to the Stripe billing portal to switch or
 *   cancel, so nobody ever ends up with two subscriptions at once.
 */
export async function POST(req: NextRequest) {
  try {
    if (!isStripeConfigured() || !hasAdminClient()) {
      return jsonError(503, "Upgrades aren't available yet. Payments are still being set up.");
    }

    const { supabase, user } = await getRequestUser();
    if (!user) return jsonError(401, 'Unauthorized');

    const body = await readJson(req);
    const planTarget = typeof body?.planTarget === 'string' ? body.planTarget.toLowerCase() : '';
    if (!isPaidPlan(planTarget) && planTarget !== 'free') {
      return jsonError(400, 'Invalid subscription target plan');
    }

    const stripe = getStripe();
    const origin = req.nextUrl.origin;
    const { data: profile } = await supabase
      .from('users')
      .select('stripe_customer_id, stripe_subscription_id, email, plan')
      .eq('id', user.id)
      .maybeSingle();

    if (profile?.plan === planTarget) {
      return jsonError(400, `You are already on the ${planTarget} plan`);
    }

    // Already subscribed: change or cancel in the billing portal.
    if (profile?.stripe_subscription_id && profile.stripe_customer_id) {
      const portal = await stripe.billingPortal.sessions.create({
        customer: profile.stripe_customer_id,
        return_url: `${origin}/`,
      });
      return NextResponse.json({ url: portal.url });
    }
    if (!isPaidPlan(planTarget)) {
      return jsonError(400, 'You are already on the free plan');
    }

    let customerId = profile?.stripe_customer_id as string | null | undefined;
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email || profile?.email || undefined,
        metadata: { userId: user.id },
      });
      customerId = customer.id;
      // Users cannot write billing columns themselves; use the service role.
      const { error: saveError } = await createAdminClient()
        .from('users')
        .update({ stripe_customer_id: customerId })
        .eq('id', user.id);
      if (saveError) {
        console.error('Could not save Stripe customer id:', saveError);
        return jsonError(500, 'Could not start checkout. Please try again.');
      }
    }

    const params: Stripe.Checkout.SessionCreateParams = {
      customer: customerId,
      client_reference_id: user.id,
      line_items: [{ price: priceIdFor(planTarget)!, quantity: 1 }],
      mode: 'subscription',
      success_url: `${origin}/?subscription=success`,
      cancel_url: `${origin}/?subscription=canceled`,
      metadata: { userId: user.id, planTarget },
      subscription_data: { metadata: { userId: user.id, planTarget } },
    };
    if (managedPaymentsEnabled()) {
      // Stripe is the merchant of record: it collects the billing address,
      // calculates and remits tax, and picks payment methods.
      params.managed_payments = { enabled: true };
    } else {
      params.billing_address_collection = 'auto';
    }

    const session = await stripe.checkout.sessions.create(params);
    return NextResponse.json({ url: session.url });
  } catch (err) {
    console.error('Stripe checkout error:', err);
    return jsonError(500, errorMessage(err, 'Failed to initiate subscription checkout'));
  }
}
