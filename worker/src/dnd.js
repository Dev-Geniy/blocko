// «Не беспокоить»: человек сам ставит статус в statuses/{uid} (сайт, правила базы проверяют поля).
// Пока статус действует, звонки к нему не звонят (сразу «пропущенный»), а остальные уведомления
// приходят без звука. until = 0 — пока сам не снимет, иначе время окончания (мс).

/** Действует ли «Не беспокоить» в записи статуса на момент now */
export function dndActive(st, now = Date.now()) {
  if (!st || st.kind !== 'dnd') return false;
  const until = Number(st.until || 0);
  return until === 0 || until > now;
}

/** Прочитать статус человека и сказать, включено ли у него «Не беспокоить» */
export async function readDnd(db, uid, now = Date.now()) {
  const st = await db.get(`statuses/${uid}`).catch(() => null);
  return dndActive(st, now);
}
