import { POST as handleWebhookPost } from '../sampattupay/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = handleWebhookPost;
