import { db } from './db'
import { dayjs, today } from './format'
import { download } from './io'
import { useSettings } from '../store/settings'

const SITE = 'https://penny.astrumstudio.top'

/** A daily recurring calendar event — the most reliable reminder, works with the app closed. */
export function exportReminderICS(time: string) {
  const [h, m] = time.split(':').map((x) => parseInt(x, 10))
  const start = dayjs().hour(h).minute(m).second(0)
  const stamp = dayjs().format('YYYYMMDD[T]HHmmss')
  const local = start.format('YYYYMMDD[T]HHmmss')
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Astrum Studio//Penny//ZH',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:penny-daily-reminder@astrumstudio.top`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${local}`,
    'DURATION:PT5M',
    'RRULE:FREQ=DAILY',
    'SUMMARY:记一下今天的账',
    `DESCRIPTION:打开 Penny 记账：${SITE}`,
    `URL:${SITE}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:记一下今天的账',
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
  download('penny-reminder.ics', ics, 'text/calendar;charset=utf-8')
}

export async function enableNotifications() {
  if (!('Notification' in window)) throw new Error('当前浏览器不支持通知')
  const p = await Notification.requestPermission()
  if (p !== 'granted') throw new Error('通知权限被拒绝，可在浏览器设置中重新开启')
  return true
}

const LAST_KEY = 'penny-reminder-last'

/** Called every minute while the app is open (including in the background). */
export async function checkReminder() {
  const { reminderOn, reminderTime } = useSettings.getState()
  if (!reminderOn || !('Notification' in window) || Notification.permission !== 'granted') return
  const now = dayjs()
  if (now.format('HH:mm') < reminderTime) return
  let last = ''
  try {
    last = localStorage.getItem(LAST_KEY) ?? ''
  } catch {
    /* noop */
  }
  if (last === today()) return
  const n = await db.transactions.where('date').equals(today()).count()
  try {
    localStorage.setItem(LAST_KEY, today())
  } catch {
    /* noop */
  }
  if (n > 0) return
  const reg = await navigator.serviceWorker?.getRegistration()
  const opts = { body: '今天还没有记账，花一分钟记一下吧。', icon: '/pwa-192.png', badge: '/pwa-192.png', tag: 'penny-daily', data: { url: '/' } }
  if (reg) await reg.showNotification('Penny 记账', opts)
  else new Notification('Penny 记账', opts)
}
