// Focus (or open) the app when a reminder notification is tapped.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if ('focus' in c) return c.focus()
      return self.clients.openWindow(url)
    }),
  )
})

// Android "share to Penny" (Web Share Target): the OS POSTs text / screenshots here.
// Stash them in a cache, then open the app, which picks them up and runs recognition.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'POST' || url.pathname !== '/share-target') return
  event.respondWith(
    (async () => {
      try {
        const form = await event.request.formData()
        const cache = await caches.open('penny-share')
        for (const k of await cache.keys()) await cache.delete(k)
        const files = form.getAll('images').filter((f) => f && typeof f === 'object' && f.size > 0).slice(0, 6)
        for (let i = 0; i < files.length; i++) await cache.put(`/__share/img-${i}`, new Response(files[i], { headers: { 'content-type': files[i].type || 'image/png' } }))
        const text = [form.get('title'), form.get('text'), form.get('url')].filter(Boolean).join(' ').trim()
        await cache.put('/__share/meta', new Response(JSON.stringify({ text, images: files.length, at: Date.now() }), { headers: { 'content-type': 'application/json' } }))
      } catch (e) {
        // fall through: the app opens without shared content
      }
      return Response.redirect('/share?shared=1', 303)
    })(),
  )
})
