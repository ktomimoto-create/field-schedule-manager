// check-icon-align.mjs がページに入れる仮の予定・名簿。
// 未ログインでは本番の表を読めない（2026-12-25〜）ので、デモログインの画面には予定が出ない。
// 読み取りだけをここで返す。書き込みは止める。名前・物件はすべて架空。
(() => {
  const day = n => new Date(Date.now() + 9 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
  const face = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18"><rect width="18" height="18" fill="#94a3b8"/></svg>')}`;
  const staff = ['見本 一郎', '例田 二郎', '仮谷 三郎', '試野 四郎', '架空 五郎', '休井 六郎', '休田 七郎', '内野 八子', '内田 九子'].map((name, i) => ({
    id: i + 1, name, email: `m${i}@example.com`, default_course: String(i + 1), is_active: i < 7 ? 1 : 0, role: 'staff',
    employee_code: String(100 + i), branch: 'tokyo', avatar_url: i % 2 ? null : face,
  }));
  const places = {
    9001: ['東京都新宿区西新宿2丁目8-1', '見本マンション西新宿', '新宿区'], 9002: ['東京都中野区中野4丁目8-1', '例レジデンス中野', '中野区'],
    9003: ['東京都杉並区阿佐谷南1丁目15-1', '仮ハイツ阿佐谷', '杉並区'], 9004: ['東京都品川区広町2丁目1-36', '試コート品川', '品川区'],
  };
  const properties = Object.entries(places).map(([unit_number, [address, property_name, area]], i) => ({
    id: i + 1, unit_number, property_name, address, prefecture: '23', area, model_type: 'H', box_count: 11,
  }));
  const schedules = [];
  const add = (date, staffId, unit, over = {}) => {
    const p = places[unit];
    const id = 101 + schedules.length;
    schedules.push({
      id, status: 'confirmed', division: 'FTS', type: null, box: null, unit_number: unit, property_name: p?.[1] ?? '', work_type: '障害',
      description: '確認用の仮の予定', target_time: null, date, staff_id: staffId, staff_name: staff[staffId - 1]?.name ?? '', area: p?.[2] ?? null,
      prefecture: p ? '23' : null, transport: null, co_worker: null, request_number: null, time_limit: null, course: staffId ? String(staffId) : null,
      result: null, started_at: null, completed_at: null, notes: null, disorder_type: null, level: null, level_3: null, is_transferred: 1,
      sort_order: id, branch: 'tokyo', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', xmin: String(id), ...over,
    });
  };
  for (const d of [day(0), day(1)]) {
    add(d, 1, '9001', { result: '完了', completed_at: '10:20' });
    add(d, 1, '9002', { result: 'NG', completed_at: '11:40' });
    add(d, 2, '9003', { target_time: '14:00', notes: '追加' });
    add(d, 3, '9004');
    add(d, 4, '9001', { result: 'キャンセル', status: 'cancelled' });
    add(d, 5, '9002');
    // 委託の 1 社: 「追加」の札と、同じエリアの予定が離れて登録されている場合（予定のエリアは空で、物件の住所から出す）
    const consign = { division: '委託', staff_name: 'ALSOK見本', course: null, area: null, prefecture: null };
    add(d, null, '9002', { ...consign, result: '完了', completed_at: '12:26' });
    add(d, null, '9004', { ...consign, result: '完了', completed_at: '12:40' });
    add(d, null, '9001', { ...consign, box: '追加' });
    add(d, null, '9002', { ...consign, box: '追加' });
    add(d, null, '9003', { ...consign, box: '追加' });
    add(d, null, '9001', consign);
    for (const id of [6, 7, 8, 9]) add(d, id, null, { property_name: '公休', work_type: '休暇' });
  }
  const workTypes = ['障害', '定期', '工事', '2次', '休暇'].map((name, i) => ({ id: i + 1, name, color: '#888', is_internal: 0, sort_order: i }));
  const tables = { staff, properties, schedules, work_types: workTypes };

  // 車・バイクの使い方（中継 fsm-vehicle-day の返事の形）。ナンバーは架空
  const uses = [['1234', 'フリード', '見本'], ['5678', 'PCX', '例田'], ['9012', 'フリード', '架空']].map(([reg_no, model, user]) => ({ reg_no, model, users: [user], funnavi: false, starts_at: null, ends_at: null }));

  const real = window.fetch;
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : (input.url ?? String(input)), location.href);
    if (url.pathname.endsWith('/functions/v1/fsm-vehicle-day')) return new Response(JSON.stringify({ uses }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (!url.pathname.includes('/rest/v1/')) return real(input, init);
    const method = (init?.method || input?.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') return new Response('{"message":"確認用の画面では書き込みません"}', { status: 403, headers: { 'content-type': 'application/json' } });
    let rows = tables[url.pathname.split('/').pop()] ?? [];
    for (const [k, v] of url.searchParams) if (v.startsWith('eq.')) rows = rows.filter(r => !(k in r) || String(r[k]) === v.slice(3));
    rows = rows.slice(Number(url.searchParams.get('offset') || 0));
    const one = (new Headers(init?.headers ?? input?.headers ?? {}).get('accept') || '').includes('vnd.pgrst.object');
    return new Response(JSON.stringify(one ? (rows[0] ?? null) : rows), { status: 200, headers: { 'content-type': 'application/json', 'content-range': `0-${rows.length}/${rows.length}` } });
  };
})();
