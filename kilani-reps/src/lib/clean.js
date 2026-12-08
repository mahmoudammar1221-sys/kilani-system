// تنضيف الجهاز: بيمسح الكاش المحلي ويعيد التحميل، وبيحتفظ بالدخول والجهاز والمظهر. بيانات الشغل على السيرفر ما بتتمسحش.
export async function cleanDevice(keep) {
  try { Object.keys(localStorage).filter((k) => !keep.includes(k)).forEach((k) => localStorage.removeItem(k)) } catch {}
  try { sessionStorage.clear() } catch {}
  try { for (const k of await caches.keys()) await caches.delete(k) } catch {}
  try { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister() } catch {}
  location.reload()
}
