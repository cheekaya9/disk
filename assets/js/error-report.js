// نافذة الأخطاء البرمجية: تعرض تفاصيل أي خطأ غير معالج مع زر "نسخ" لإرساله للمطوّر.
// لا تحفظ شيئاً في قاعدة البيانات ولا تقرأ كلمات المرور. تُعرض كل خطأ مرة واحدة في الجلسة.
(function () {
  'use strict';

  var MAX_REPORTS = 20;
  var reportedCount = 0;
  var seen = {};

  function safe(fn, fallback) { try { return fn(); } catch (e) { return fallback; } }

  function appVersion() {
    var m = document.querySelector('meta[name="app-version"]');
    return m ? m.getAttribute('content') : '';
  }

  function currentUser() {
    return safe(function () {
      var u = JSON.parse(localStorage.getItem('courier_user') || 'null');
      return u ? ((u.role || '') + ' / ' + (u.username || '')) : 'غير مسجّل الدخول';
    }, '');
  }

  function currentPlace() {
    return safe(function () {
      var tab = localStorage.getItem('adminActiveTab') || '';
      return (location.pathname || '') + (location.hash || '') + (tab ? ' | تبويب: ' + tab : '');
    }, '');
  }

  function describeError(err) {
    if (!err) return { message: 'خطأ غير معروف', stack: '' };
    if (typeof err === 'string') return { message: err, stack: '' };
    var msg = err.message || String(err);
    if (err.code) msg = '[' + err.code + '] ' + msg;
    if (err.details) msg += '\nالتفاصيل: ' + err.details;
    return { message: msg, stack: err.stack || '' };
  }

  function buildReport(kind, err, where) {
    var d = describeError(err);
    var lines = [
      '=== تقرير خطأ ===',
      'النوع: ' + kind,
      'الوقت: ' + new Date().toISOString(),
      'النسخة: ' + appVersion(),
      'المستخدم: ' + currentUser(),
      'المكان: ' + currentPlace(),
      'المتصفح: ' + safe(function () { return navigator.userAgent; }, ''),
      'الرسالة: ' + d.message
    ];
    if (where && where.file) lines.push('الملف: ' + where.file + ':' + (where.line || 0) + ':' + (where.col || 0));
    if (d.stack) lines.push('التتبع:\n' + String(d.stack).slice(0, 1500));
    return lines.join('\n');
  }

  function copyText(text, onDone) {
    var fallback = function () {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.opacity = '0'; ta.style.top = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      onDone(ok);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { onDone(true); }, fallback);
    } else {
      fallback();
    }
  }

  function showDialog(text) {
    var old = document.getElementById('qqq-error-report');
    if (old) old.parentNode.removeChild(old);

    var overlay = document.createElement('div');
    overlay.id = 'qqq-error-report';
    overlay.setAttribute('style', 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px;');

    var box = document.createElement('div');
    box.setAttribute('style', 'background:#1e293b;color:#f1f5f9;border-radius:14px;max-width:460px;width:100%;padding:16px;box-shadow:0 10px 40px rgba(0,0,0,.4);font-family:inherit;');

    var title = document.createElement('div');
    title.textContent = 'حدث خطأ في البرنامج';
    title.setAttribute('style', 'font-weight:800;font-size:15px;margin-bottom:6px;color:#fca5a5;');

    var hint = document.createElement('div');
    hint.textContent = 'اضغط "نسخ التفاصيل" وأرسلها للمطوّر.';
    hint.setAttribute('style', 'font-size:12px;color:#cbd5e1;margin-bottom:10px;');

    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.setAttribute('dir', 'ltr');
    area.setAttribute('style', 'width:100%;height:200px;background:#0f172a;color:#e2e8f0;border:1px solid #334155;border-radius:8px;padding:8px;font-size:11px;font-family:monospace;resize:vertical;box-sizing:border-box;');

    var row = document.createElement('div');
    row.setAttribute('style', 'display:flex;gap:8px;margin-top:10px;');

    var status = document.createElement('span');
    status.setAttribute('style', 'font-size:12px;align-self:center;color:#86efac;');

    var copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.textContent = 'نسخ التفاصيل';
    copyBtn.setAttribute('style', 'flex:1;min-height:38px;border:0;border-radius:10px;background:#3b82f6;color:#fff;font-weight:700;cursor:pointer;');
    copyBtn.onclick = function () {
      copyText(text, function (ok) {
        status.textContent = ok ? 'تم النسخ' : 'تعذّر النسخ، حدّد النص يدوياً';
        if (!ok) { area.focus(); area.select(); }
      });
    };

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = 'إغلاق';
    closeBtn.setAttribute('style', 'min-height:38px;padding:0 16px;border:1px solid #475569;border-radius:10px;background:transparent;color:#e2e8f0;font-weight:700;cursor:pointer;');
    closeBtn.onclick = function () { overlay.parentNode.removeChild(overlay); };

    row.appendChild(copyBtn);
    row.appendChild(closeBtn);
    box.appendChild(title);
    box.appendChild(hint);
    box.appendChild(area);
    box.appendChild(row);
    box.appendChild(status);
    overlay.appendChild(box);
    (document.body || document.documentElement).appendChild(overlay);
  }

  function report(kind, err, where) {
    try {
      var d = describeError(err);
      if (/ResizeObserver loop/.test(d.message)) return; // خطأ متصفح غير مؤذٍ
      var key = kind + '|' + d.message + '|' + (where && where.file || '') + '|' + (where && where.line || '');
      if (seen[key] || reportedCount >= MAX_REPORTS) return;
      seen[key] = true;
      reportedCount++;
      showDialog(buildReport(kind, err, where));
    } catch (e) { /* لا نكسر الصفحة بسبب نافذة الأخطاء نفسها */ }
  }

  window.addEventListener('error', function (e) {
    report('خطأ برمجي', e.error || e.message, { file: e.filename, line: e.lineno, col: e.colno });
  });
  window.addEventListener('unhandledrejection', function (e) {
    report('خطأ غير معالج (Promise)', e.reason);
  });

  window.QQQErrorReport = { show: report };
})();
