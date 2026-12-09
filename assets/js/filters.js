/* ==========================================================================
   Ukrainian HAM (Cambridge, UK) - RFC 5545 .ics Calendar Export
   ========================================================================== */

(function () {
  'use strict';

  function escapeIcsText(str) {
    return String(str || '')
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  }

  function initIcsDownloads() {
    var buttons = document.querySelectorAll('[data-ics-download]');
    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var title = btn.getAttribute('data-title') || 'Ukrainian HAM Event';
        var start = btn.getAttribute('data-start') || '20270117T150000Z';
        var end = btn.getAttribute('data-end') || '20270117T173000Z';
        var location = btn.getAttribute('data-location') || 'Cambridge, UK (Venue announced before event)';
        var description = btn.getAttribute('data-description') || 'Ukrainian Heritage, Art & Music Centre (Ukrainian HAM)';
        var slug = btn.getAttribute('data-slug') || 'ukrainian-ham-event';
        var uid = slug + '@ukrhamcentre.co.uk';
        var stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';

        var lines = [
          'BEGIN:VCALENDAR',
          'VERSION:2.0',
          'PRODID:-//Ukrainian HAM Centre//Cambridge UK//EN',
          'CALSCALE:GREGORIAN',
          'METHOD:PUBLISH',
          'BEGIN:VEVENT',
          'UID:' + uid,
          'DTSTAMP:' + stamp,
          'DTSTART:' + start,
          'DTEND:' + end,
          'SUMMARY:' + escapeIcsText(title),
          'LOCATION:' + escapeIcsText(location),
          'DESCRIPTION:' + escapeIcsText(description),
          'END:VEVENT',
          'END:VCALENDAR'
        ];

        var blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = slug + '.ics';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () {
          URL.revokeObjectURL(url);
        }, 1000);
      });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    initIcsDownloads();
  });
})();
