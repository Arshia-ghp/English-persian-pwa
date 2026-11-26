import React, { useEffect, useState } from 'react';
import { NavLink, Routes, Route, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { db } from './db';
import { categories, labels, type Item, type Category } from './model';
import { importRows, rate, saveItem, softDelete } from './services';
import { exportCSV, exportJSON, parseCSV, restoreJSON } from './backup';
import { useUI } from './store';
import { ratingValues } from './fsrs';
import { createClient } from '@supabase/supabase-js';
import { SheetsAdapter, SupabaseAdapter, synchronize } from './sync';

const names = [
  ['/', 'داشبورد'],
  ['/add', 'ثبت آیتم'],
  ['/bank', 'بانک من'],
  ['/review', 'مرور'],
  ['/stats', 'آمار'],
  ['/backup', 'پشتیبان‌گیری'],
  ['/settings', 'تنظیمات'],
  ['/sync', 'همگام‌سازی'],
];

function Shell({ children }: { children: React.ReactNode }) {
  const toast = useUI((s) => s.toast);
  return (
    <div className="shell">
      <aside>
        <div className="brand">
          واژه‌یار <small>یادگیری انگلیسی</small>
        </div>
        <nav>
          {names.map(([p, n]) => (
            <NavLink key={p} to={p} end={p === '/'}>
              {n}
            </NavLink>
          ))}
        </nav>
        <div className="aside-note">یادگیری محلی، حتی بدون اینترنت</div>
      </aside>
      <main>
        <header>
          <span>
            انگلیسی <b>←</b> فارسی
          </span>
          <span className="status">● ذخیره محلی فعال</span>
        </header>
        <section className="content">{children}</section>
      </main>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <div className="page-title">
        <h1>{title}</h1>
      </div>
      {children}
    </>
  );
}

function Dashboard() {
  const rows = useLiveQuery(() => db.items.filter((x) => !x.deletedAt).toArray(), []) || [];
  const reviews = useLiveQuery(() => db.reviews.toArray(), []) || [];
  const due = rows.filter((x) => x.due <= new Date().toISOString()).length;
  return (
    <Page title="داشبورد">
      <div className="metrics">
        <Metric title="کل آیتم‌ها" value={rows.length} />
        <Metric title="آماده مرور" value={due} />
        <Metric title="مرورهای انجام‌شده" value={reviews.length} />
        <Metric title="علاقه‌مندی‌ها" value={rows.filter((x) => x.favorite).length} />
      </div>
      <div className="panel welcome">
        <div>
          <h2>امروز چه چیزی یاد می‌گیری؟</h2>
          <p>واژه‌ها و عبارت‌های خودت را ثبت کن و با مرور فاصله‌دار به خاطر بسپار.</p>
          <NavLink className="button" to="/review">
            شروع مرور
          </NavLink>
        </div>
        <div className="welcome-symbol">
          واژه
          <br />
          یار
        </div>
      </div>
      <h2 className="section-title">آخرین موارد ثبت‌شده</h2>
      <ItemList items={[...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5)} />
    </Page>
  );
}

function Metric({ title, value }: { title: string; value: number }) {
  return (
    <div className="metric">
      <span>{title}</span>
      <strong>{value}</strong>
    </div>
  );
}

function AddItem() {
  const notify = useUI((s) => s.notify);
  const navigate = useNavigate();
  const [form, set] = useState<any>({
    english: '',
    persian: '',
    category: 'word',
    source: localStorage.getItem('lastSource') || '',
    example: '',
    exampleFa: '',
    grammar: '',
    phonetic: '',
    notes: '',
    favorite: false,
  });
  const [editing, setEditing] = useState('');
  const [busy, B] = useState(false);
  const change = (k: string, v: any) => set((x: any) => ({ ...x, [k]: v }));

  useEffect(() => {
    const raw = sessionStorage.getItem('editing-item');
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed?.id) {
          setEditing(parsed.id);
          set((x: any) => ({ ...x, ...parsed }));
        }
      } catch {
        // ignore invalid session draft
      }
      sessionStorage.removeItem('editing-item');
    }
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        (document.getElementById('save') as HTMLButtonElement)?.click();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    B(true);
    try {
      await saveItem(form, editing || undefined);
      localStorage.setItem('lastSource', form.source);
      notify(editing ? 'ویرایش ذخیره شد' : 'آیتم ذخیره شد');
      const wasEditing = Boolean(editing);
      setEditing('');
      set({
        english: '',
        persian: '',
        category: form.category,
        source: form.source,
        example: '',
        exampleFa: '',
        grammar: '',
        phonetic: '',
        notes: '',
        favorite: false,
      });
      if (wasEditing) navigate('/bank');
    } catch (e: any) {
      notify(e.message || 'ذخیره انجام نشد');
    } finally {
      B(false);
    }
  }

  async function smart() {
    if (!form.english && !form.persian) return notify('ابتدا انگلیسی یا معنی فارسی را وارد کنید');
    const key = import.meta.env.VITE_GEMINI_API_KEY || import.meta.env.VITE_OPENROUTER_API_KEY;
    if (!key) return notify('برای تکمیل هوشمند، کلید API در تنظیمات محیط لازم است');
    try {
      const r = await fetch(
        import.meta.env.VITE_GEMINI_API_KEY
          ? 'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=' + key
          : 'https://openrouter.ai/api/v1/chat/completions',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(import.meta.env.VITE_OPENROUTER_API_KEY ? { Authorization: `Bearer ${key}` } : {}),
          },
          body: JSON.stringify(
            import.meta.env.VITE_GEMINI_API_KEY
              ? {
                  contents: [
                    {
                      parts: [
                        {
                          text: `Return JSON with english,persian,example,exampleFa,phonetic for ${form.english || form.persian}`,
                        },
                      ],
                    },
                  ],
                }
              : {
                  model: 'openai/gpt-4o-mini',
                  messages: [
                    {
                      role: 'user',
                      content: `Give JSON {english,persian,example,exampleFa,phonetic} for ${form.english || form.persian}`,
                    },
                  ],
                }
          ),
          signal: AbortSignal.timeout(10000),
        }
      );
      const d = await r.json();
      const text = import.meta.env.VITE_GEMINI_API_KEY
        ? d.candidates?.[0]?.content?.parts?.[0]?.text
        : d.choices?.[0]?.message?.content;
      const obj = JSON.parse(String(text).replace(/```json|```/g, ''));
      set((x: any) => ({
        ...obj,
        ...x,
        example: obj.example || x.example,
        exampleFa: obj.exampleFa || x.exampleFa,
        phonetic: obj.phonetic || x.phonetic,
      }));
      notify('پیشنهاد تکمیل شد؛ بازبینی کنید');
    } catch {
      notify('تکمیل هوشمند ناموفق بود؛ اطلاعات فعلی حفظ شد');
    }
  }

  const play = (lang: string) => {
    try {
      const u = new SpeechSynthesisUtterance(form.english);
      u.lang = lang;
      speechSynthesis.speak(u);
    } catch {
      notify('پخش تلفظ در این مرورگر در دسترس نیست');
    }
  };

  return (
    <Page title={editing ? 'ویرایش آیتم' : 'ثبت آیتم'}>
      <form className="panel form-grid" onSubmit={submit}>
        <label>
          عبارت انگلیسی
          <input required value={form.english} onChange={(e) => change('english', e.target.value)} dir="ltr" />
        </label>
        <label>
          معنی فارسی
          <input required value={form.persian} onChange={(e) => change('persian', e.target.value)} />
        </label>
        <label>
          دسته‌بندی
          <select value={form.category} onChange={(e) => change('category', e.target.value)}>
            {categories.map((c) => (
              <option value={c} key={c}>
                {labels[c]}
              </option>
            ))}
          </select>
        </label>
        <label>
          جلسه یا منبع
          <input value={form.source} onChange={(e) => change('source', e.target.value)} />
        </label>
        <label>
          مثال انگلیسی
          <input value={form.example} onChange={(e) => change('example', e.target.value)} dir="ltr" />
        </label>
        <label>
          ترجمه مثال
          <input value={form.exampleFa} onChange={(e) => change('exampleFa', e.target.value)} />
        </label>
        <label>
          ساختار گرامری
          <input value={form.grammar} onChange={(e) => change('grammar', e.target.value)} />
        </label>
        <label>
          تلفظ فونتیک
          <input value={form.phonetic} onChange={(e) => change('phonetic', e.target.value)} dir="ltr" />
        </label>
        <label className="wide">
          نکات تکمیلی
          <textarea value={form.notes} onChange={(e) => change('notes', e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={form.favorite} onChange={(e) => change('favorite', e.target.checked)} /> علاقه‌مندی
        </label>
        <div className="actions wide">
          <button id="save" className="button" disabled={busy}>
            {busy ? 'در حال ذخیره…' : 'ذخیره آیتم'}
          </button>
          <button type="button" className="button secondary" onClick={smart}>
            تکمیل هوشمند
          </button>
          <button type="button" className="button secondary" onClick={() => play('en-US')}>
            پخش آمریکایی
          </button>
          <button type="button" className="button secondary" onClick={() => play('en-GB')}>
            پخش بریتانیایی
          </button>
        </div>
      </form>
    </Page>
  );
}

function ItemList({
  items,
  onEdit,
  onRefresh,
}: {
  items: Item[];
  onEdit?: (x: Item) => void;
  onRefresh?: () => void;
}) {
  const notify = useUI((s) => s.notify);
  if (!items.length) return <div className="empty">هنوز آیتمی ثبت نشده است.</div>;
  return (
    <div className="item-list">
      {items.map((x) => (
        <article className="item-row" key={x.id}>
          <div className="item-main">
            <strong dir="ltr">{x.english}</strong>
            <span>{x.persian}</span>
            <small>
              {labels[x.category]}
              {x.source ? ` · ${x.source}` : ''}
            </small>
            {x.example && <em dir="ltr">{x.example}</em>}
          </div>
          <div className="row-actions">
            <button
              title="علاقه‌مندی"
              onClick={async () => {
                await db.items.update(x.id, { favorite: !x.favorite, updatedAt: new Date().toISOString() });
                onRefresh?.();
              }}
            >
              {x.favorite ? '★' : '☆'}
            </button>
            {onEdit && (
              <button title="ویرایش" onClick={() => onEdit(x)}>
                ویرایش
              </button>
            )}
            <button
              title="حذف نرم"
              onClick={async () => {
                await softDelete(x);
                notify('آیتم به‌صورت نرم حذف شد');
                onRefresh?.();
              }}
            >
              حذف
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}

function Bank() {
  const rows = useLiveQuery(() => db.items.filter((x) => !x.deletedAt).toArray(), []) || [];
  const [q, Q] = useState('');
  const [cat, C] = useState('all');
  const [src, S] = useState('all');
  const [fav, F] = useState(false);
  const navigate = useNavigate();
  const sources = [...new Set(rows.map((x) => x.source).filter(Boolean))];
  const filtered = rows.filter(
    (x) =>
      (!q || `${x.english} ${x.persian} ${x.example}`.toLowerCase().includes(q.toLowerCase())) &&
      (cat === 'all' || x.category === cat) &&
      (src === 'all' || x.source === src) &&
      (!fav || x.favorite)
  );
  const open = (x: Item) => {
    sessionStorage.setItem('editing-item', JSON.stringify(x));
    navigate('/add');
  };
  return (
    <Page title="بانک من">
      <div className="filters">
        <input placeholder="جستجو در انگلیسی و فارسی" value={q} onChange={(e) => Q(e.target.value)} />
        <select value={cat} onChange={(e) => C(e.target.value)}>
          <option value="all">همه دسته‌ها</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {labels[c]}
            </option>
          ))}
        </select>
        <select value={src} onChange={(e) => S(e.target.value)}>
          <option value="all">همه جلسات</option>
          {sources.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <label className="check">
          <input type="checkbox" checked={fav} onChange={(e) => F(e.target.checked)} /> علاقه‌مندی
        </label>
      </div>
      <p className="muted">{filtered.length} آیتم</p>
      <ItemList items={filtered} onEdit={open} />
    </Page>
  );
}

function Review() {
  const rows = useLiveQuery(() => db.items.filter((x) => !x.deletedAt).toArray(), []) || [];
  const [scope, S] = useState('due');
  const [category, C] = useState('all');
  const [mode, M] = useState('classic');
  const [idx, I] = useState(0);
  const [show, V] = useState(false);
  const [busy, B] = useState(false);
  const [session, K] = useState('all');
  const list = rows.filter(
    (x) =>
      (scope === 'free' || x.due <= new Date().toISOString()) &&
      (category === 'all' || x.category === category) &&
      (session === 'all' || x.source === session) &&
      (scope !== 'favorite' || x.favorite)
  );
  const item = list[idx % Math.max(1, list.length)];
  const notify = useUI((s) => s.notify);

  async function grade(n: number) {
    if (!item || busy) return;
    B(true);
    try {
      await rate(item, n, mode);
      I(idx + 1);
      V(false);
    } catch {
      notify('ثبت مرور ناموفق بود');
    } finally {
      B(false);
    }
  }

  const prompt = mode === 'reverse' ? item?.persian : item?.english;
  const play = () => {
    try {
      if (!item) return;
      const u = new SpeechSynthesisUtterance(item.english);
      u.lang = localStorage.getItem('voice') || 'en-US';
      speechSynthesis.speak(u);
    } catch {
      // ignore speech synthesis errors
    }
  };

  return (
    <Page title="مرور">
      <div className="filters">
        <select
          value={scope}
          onChange={(e) => {
            S(e.target.value);
            I(0);
          }}
        >
          <option value="due">موعددار امروز</option>
          <option value="free">تمرین آزاد</option>
          <option value="favorite">علاقه‌مندی‌ها</option>
        </select>
        <select value={category} onChange={(e) => C(e.target.value)}>
          <option value="all">همه دسته‌ها</option>
          {categories.map((c) => (
            <option value={c} key={c}>
              {labels[c]}
            </option>
          ))}
        </select>
        <select value={session} onChange={(e) => K(e.target.value)}>
          <option value="all">همه جلسات</option>
          {[...new Set(rows.map((x) => x.source).filter(Boolean))].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select
          value={mode}
          onChange={(e) => {
            M(e.target.value);
            V(false);
          }}
        >
          <option value="classic">کلاسیک</option>
          <option value="cloze">Cloze</option>
          <option value="reverse">معکوس</option>
        </select>
      </div>
      {!item ? (
        <div className="empty">موردی برای مرور نیست؛ حالت تمرین آزاد را امتحان کنید.</div>
      ) : (
        <div className="review-card">
          <small>
            {idx + 1} از {list.length} · {labels[item.category]}
          </small>
          <h2 dir={mode === 'reverse' ? 'auto' : 'ltr'}>
            {mode === 'cloze' && item.example
              ? item.example.replace(new RegExp(item.english.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '_____')
              : prompt}
          </h2>
          <button className="button secondary" onClick={() => V(!show)}>
            {show ? 'پنهان کردن پاسخ' : 'نمایش پاسخ'}
          </button>
          {show && (
            <div className="answer">
              <strong>{mode === 'reverse' ? item.english : item.persian}</strong>
              {item.example && <p dir="ltr">{item.example}</p>}
              {mode !== 'reverse' && <button onClick={play}>🔊 تلفظ</button>}
            </div>
          )}
          <div className="ratings">
            {[
              ['again', ratingValues.again, 'دوباره'],
              ['hard', ratingValues.hard, 'سخت'],
              ['good', ratingValues.good, 'خوب'],
              ['easy', ratingValues.easy, 'آسان'],
            ].map(([k, n, label]) => (
              <button key={String(k)} disabled={!show || busy} onClick={() => grade(Number(n))}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </Page>
  );
}

function Stats() {
  const rows = useLiveQuery(() => db.items.filter((x) => !x.deletedAt).toArray(), []) || [];
  const logs = useLiveQuery(() => db.reviews.toArray(), []) || [];
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - 13 + i);
    const key = d.toISOString().slice(0, 10);
    return { day: key.slice(5), count: logs.filter((x) => x.reviewedAt.slice(0, 10) === key).length };
  });
  const cats = categories
    .map((c) => ({ name: labels[c], value: rows.filter((x) => x.category === c).length }))
    .filter((x) => x.value);
  const streak = (() => {
    let n = 0;
    const d = new Date();
    const keys = new Set(logs.map((x) => x.reviewedAt.slice(0, 10)));
    while (keys.has(d.toISOString().slice(0, 10))) {
      n++;
      d.setDate(d.getDate() - 1);
    }
    return n;
  })();

  return (
    <Page title="آمار">
      <div className="metrics">
        <Metric title="کل آیتم‌ها" value={rows.length} />
        <Metric title="موعد مرور" value={rows.filter((x) => x.due <= new Date().toISOString()).length} />
        <Metric title="مرور کل" value={logs.length} />
        <Metric title="استریک روزانه" value={streak} />
      </div>
      <div className="charts">
        <div className="panel">
          <h2>فعالیت ۱۴ روز اخیر</h2>
          <div className="chart">
            <ResponsiveContainer>
              <BarChart data={days}>
                <XAxis dataKey="day" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" fill="#087f72" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="panel">
          <h2>تفکیک دسته‌بندی</h2>
          <div className="chart">
            <ResponsiveContainer>
              <PieChart>
                <Pie data={cats} dataKey="value" nameKey="name" outerRadius={88} label>
                  {cats.map((_, i) => (
                    <Cell
                      key={i}
                      fill={['#087f72', '#ef9f27', '#5472d3', '#e05e78', '#4ba98b', '#9b69c6', '#da7145', '#6f8790'][i % 8]}
                    />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
      <div className="panel progress">
        <h2>پیشرفت یادگیری</h2>
        <p>
          {rows.filter((x) => x.reps >= 5).length} مورد از {rows.length} مورد به مرحله تسلط رسیده‌اند.
        </p>
        <progress value={rows.filter((x) => x.reps >= 5).length} max={Math.max(1, rows.length)} />
      </div>
    </Page>
  );
}

function Backup() {
  const notify = useUI((s) => s.notify);
  const [preview, P] = useState<any[]>([]);
  const [cat, C] = useState<Category>('word');

  async function download(name: string, blob: Blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function backup() {
    await download(
      'english-persian-backup.json',
      new Blob([JSON.stringify(await exportJSON(), null, 2)], { type: 'application/json' })
    );
  }

  async function restore(f?: File) {
    if (!f) return;
    try {
      const n = await restoreJSON(JSON.parse(await f.text()));
      notify(`${n} آیتم بازیابی شد`);
    } catch (e: any) {
      notify(e.message || 'فایل معتبر نیست');
    }
  }

  async function csvOut() {
    await download('english-persian-anki.csv', await exportCSV());
  }

  async function csvIn(f?: File) {
    if (!f) return;
    try {
      const rows = parseCSV(await f.text());
      P(rows);
      notify(`${rows.length} ردیف برای پیش‌نمایش آماده است`);
    } catch {
      notify('خواندن CSV ناموفق بود');
    }
  }

  async function commit() {
    const r = await importRows(preview, cat);
    P([]);
    notify(`${r.added} افزوده، ${r.skipped} رد شد`);
  }

  return (
    <Page title="پشتیبان‌گیری">
      <div className="panel backup-grid">
        <div>
          <h2>پشتیبان JSON</h2>
          <p>شامل آیتم‌ها، مرورها، تنظیمات و داده‌های همگام‌سازی.</p>
          <button className="button" onClick={backup}>
            دریافت بکاپ
          </button>{' '}
          <label className="button secondary file-button">
            بازیابی JSON
            <input type="file" accept=".json,application/json" onChange={(e) => restore(e.target.files?.[0])} />
          </label>
        </div>
        <div>
          <h2>CSV و Anki</h2>
          <p>خروجی UTF-8 BOM و پیش‌نمایش قبل از ورود.</p>
          <button className="button" onClick={csvOut}>
            خروجی CSV
          </button>{' '}
          <label className="button secondary file-button">
            انتخاب CSV
            <input type="file" accept=".csv,text/csv" onChange={(e) => csvIn(e.target.files?.[0])} />
          </label>
        </div>
      </div>
      {preview.length > 0 && (
        <div className="panel">
          <h2>پیش‌نمایش ورود ({preview.length})</h2>
          <select value={cat} onChange={(e) => C(e.target.value as Category)}>
            {categories.map((c) => (
              <option value={c} key={c}>
                {labels[c]}
              </option>
            ))}
          </select>
          <div className="preview">
            {preview.slice(0, 8).map((x, i) => (
              <div key={i}>
                <b dir="ltr">{x.english}</b> — {x.persian}
              </div>
            ))}
          </div>
          <button className="button" onClick={commit}>
            ورود موارد
          </button>
        </div>
      )}
    </Page>
  );
}

function Settings() {
  const state = useUI();
  const [voice, V] = useState(localStorage.getItem('voice') || 'en-US');
  return (
    <Page title="تنظیمات">
      <div className="panel settings">
        <h2>نمایش</h2>
        <label>
          حالت رنگی
          <select value={state.theme} onChange={(e) => state.setTheme(e.target.value as any)}>
            <option value="light">روشن</option>
            <option value="dark">تیره</option>
          </select>
        </label>
        <label>
          رنگ اصلی
          <input type="color" value={state.color} onChange={(e) => state.setColor(e.target.value)} />
        </label>
        <label>
          لهجه تلفظ
          <select
            value={voice}
            onChange={(e) => {
              V(e.target.value);
              localStorage.setItem('voice', e.target.value);
            }}
          >
            <option value="en-US">American English</option>
            <option value="en-GB">British English</option>
          </select>
        </label>
        <p>ذخیره‌سازی اصلی روی همین دستگاه و در IndexedDB انجام می‌شود. Mirror اضطراری مرورگر جایگزین بکاپ مستقل نیست.</p>
        <button
          className="button secondary"
          onClick={async () => alert(`Persistent storage: ${await navigator.storage?.persist?.()}`)}
        >
          درخواست حفظ فضای ذخیره‌سازی
        </button>
      </div>
    </Page>
  );
}

function Sync() {
  const [provider, P] = useState('supabase');
  const [url, U] = useState(import.meta.env.VITE_SUPABASE_URL || '');
  const [key, K] = useState(import.meta.env.VITE_SUPABASE_ANON_KEY || '');
  const [script, G] = useState(import.meta.env.VITE_GOOGLE_SCRIPT_URL || '');
  const [pin, N] = useState('');
  const [busy, B] = useState(false);
  const notify = useUI((s) => s.notify);

  async function run() {
    B(true);
    try {
      let adapter;
      if (provider === 'sheets') adapter = new SheetsAdapter(script, pin);
      else {
        if (!url || !key) throw Error('آدرس و کلید Supabase را تنظیم کنید');
        const c = createClient(url, key);
        const { data } = await c.auth.getUser();
        if (!data.user) {
          await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin } });
          return;
        }
        adapter = new SupabaseAdapter(c);
      }
      const n = await synchronize(adapter);
      notify(`همگام‌سازی انجام شد؛ ${n} مورد دریافت شد`);
    } catch (e: any) {
      notify(e.message || 'همگام‌سازی ناموفق بود');
    } finally {
      B(false);
    }
  }

  return (
    <Page title="همگام‌سازی">
      <div className="panel settings">
        <label>
          ارائه‌دهنده
          <select value={provider} onChange={(e) => P(e.target.value)}>
            <option value="supabase">Supabase</option>
            <option value="sheets">Google Sheets</option>
          </select>
        </label>
        {provider === 'sheets' ? (
          <>
            <label>
              Google Apps Script URL
              <input value={script} onChange={(e) => G(e.target.value)} />
            </label>
            <label>
              PIN اختصاصی
              <input value={pin} onChange={(e) => N(e.target.value)} />
            </label>
          </>
        ) : (
          <>
            <label>
              Supabase URL
              <input value={url} onChange={(e) => U(e.target.value)} />
            </label>
            <label>
              Anon key
              <input value={key} onChange={(e) => K(e.target.value)} />
            </label>
            <p>ورود OAuth گوگل در این نمونه؛ برای محیط تولید، Redirect URL و Provider را در Supabase تنظیم کنید.</p>
          </>
        )}
        <button disabled={busy} className="button" onClick={run}>
          {busy ? 'در حال همگام‌سازی…' : 'همگام‌سازی اکنون'}
        </button>
        <p className="muted">
          ارسال و دریافت داده با حذف نرم، revision و حل تعارض مبتنی بر updatedAt انجام می‌شود. برای جبران اختلاف ساعت،
          تغییرات حذف نیز جداگانه ثبت می‌شوند؛ این روش تضمین ساعت سرور نیست.
        </p>
      </div>
    </Page>
  );
}

class Boundary extends React.Component<{ children: React.ReactNode }, { error: boolean }> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error ? (
      <div className="fatal">
        <h1>خطایی رخ داد</h1>
        <button onClick={() => this.setState({ error: false })}>تلاش دوباره</button>
      </div>
    ) : (
      this.props.children
    );
  }
}

export default function App() {
  return (
    <Boundary>
      <Shell>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/add" element={<AddItem />} />
          <Route path="/bank" element={<Bank />} />
          <Route path="/review" element={<Review />} />
          <Route path="/stats" element={<Stats />} />
          <Route path="/backup" element={<Backup />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/sync" element={<Sync />} />
          <Route path="*" element={<Dashboard />} />
        </Routes>
      </Shell>
    </Boundary>
  );
}