/**
 * Jarvis calendar link. Paste this into script.google.com, signed in to the Google
 * account whose calendar Jarvis should use, and deploy it as a web app (see SETUP.md).
 *
 * It can only do two things, both on your main calendar: read events and add new ones.
 * It never changes or deletes anything. Anyone with the web app's address can do those
 * two things, so treat the address like a password.
 */
function doGet() {
  return ContentService.createTextOutput('Jarvis calendar link is working.');
}

function doPost(e) {
  var reply;
  try {
    var ask = JSON.parse(e.postData.contents);
    var calendar = CalendarApp.getDefaultCalendar();
    var added = {};
    (ask.add || []).forEach(function (item) { added[item.id] = addEvent(calendar, item); });
    reply = {
      jarvis: 1,
      calendar: calendar.getId(),
      added: added,
      events: describeAll(calendar.getEvents(new Date(ask.from), new Date(ask.to))),
    };
  } catch (err) {
    reply = { jarvis: 1, error: String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(reply)).setMimeType(ContentService.MimeType.JSON);
}

// Leaves out events you've declined. One or two odd events that can't be read are skipped, but if
// more fail then Google is having trouble, so stop and let Jarvis keep the copy it already has.
function describeAll(events) {
  var out = [], failed = 0;
  events.forEach(function (event) {
    try {
      if (event.getMyStatus() !== CalendarApp.GuestStatus.NO) out.push(describe(event));
    } catch (err) {
      failed++;
      if (failed > 2 || failed === events.length) throw err;
    }
  });
  return out;
}

function day(date) {
  return Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

// All-day events are described by their dates (the end is the day after the last one), others by their times.
function describe(event) {
  var allDay = event.isAllDayEvent();
  var start = allDay ? day(event.getAllDayStartDate()) : event.getStartTime().toISOString();
  return {
    id: event.getId() + (event.isRecurringEvent() ? '|' + start : ''),
    title: event.getTitle(),
    start: start,
    end: allDay ? day(event.getAllDayEndDate()) : event.getEndTime().toISOString(),
    place: event.getLocation(),
  };
}

function localDay(text) {
  return Utilities.parseDate(text, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

// Adds one event and answers 'ok', or 'retry' if Google was busy.
// Each one is noted by its id, so asking twice adds it once, even if it has since been moved or deleted.
function addEvent(calendar, item) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var notes = PropertiesService.getScriptProperties();
    var note = notes.getProperty(item.id);
    if (note === 'added') return 'ok';
    var allDay = item.start.length === 10;
    var start = allDay ? localDay(item.start) : new Date(item.start);
    var end = allDay ? localDay(item.end) : new Date(item.end);
    // An earlier try stopped part way: see whether it got as far as making the event.
    var made = note === 'trying' && calendar.getEvents(start, end).some(function (event) {
      if (event.getTitle() !== item.title || event.isAllDayEvent() !== allDay) return false;
      var begins = allDay ? event.getAllDayStartDate() : event.getStartTime();
      return begins.getTime() === start.getTime();
    });
    if (!made) {
      notes.setProperty(item.id, 'trying');
      var options = item.place ? { location: item.place } : {};
      if (allDay) calendar.createAllDayEvent(item.title, start, end, options);
      else calendar.createEvent(item.title, start, end, options);
    }
    notes.setProperty(item.id, 'added');
    return 'ok';
  } catch (err) {
    return 'retry';
  } finally {
    lock.releaseLock();
  }
}
