import { loadDB, type DB, type OrderRec } from './store';
import { decryptSecret } from './crypto';
import { addLog } from './log';
import { sendTelegram } from './integrations';
import { enqueueMail, mailOrigin } from './mail-queue';
import { orderMail, type OrderMailEvent } from './mail-templates';

export function queueOrderMail(db: DB, order: OrderRec, event: OrderMailEvent) {
  if (order.test || !db.settings.smtp.enabled || (event !== 'staff' && (!order.emailConfirmed || !order.submission))) return;
  const recipient = event === 'staff' ? db.settings.smtp.orderEmail : order.customer.email;
  if (!recipient) return;
  enqueueMail(db, order.id + '-' + order.version + '-' + event, 'order.' + event, recipient,
    orderMail(order, event, mailOrigin()), order.code);
}

export function queueNewOrder(db: DB, order: OrderRec) {
  queueOrderMail(db, order, 'staff');
  queueOrderMail(db, order, order.pay === 'Online' ? 'paid' : 'received');
}

export async function notifyTelegram(order: OrderRec, driver = false) {
  if (order.test) return;
  const { telegram } = (await loadDB()).settings;
  const chat = driver ? telegram.chats?.driver : telegram.chats?.orders;
  const chatId = chat?.enabled ? chat.chatId : !driver && !chat?.chatId ? telegram.chatId : '';
  if (!telegram.enabled || !telegram.botToken || !chatId) return;
  const intro = driver ? 'Auslieferung gestartet' : 'Neue Bestellung';
  const origin = mailOrigin();
  const link = origin ? { inline_keyboard: [[{ text: 'Bestellzentrale öffnen', url: origin + '/admin/orders' }]] } : undefined;
  try {
    await sendTelegram(decryptSecret(telegram.botToken), chatId, intro + ' #' + order.code, link);
  } catch {
    await addLog('system', 'telegram.error', 'telegram', 'Telegram-Versand fehlgeschlagen', false);
  }
}
