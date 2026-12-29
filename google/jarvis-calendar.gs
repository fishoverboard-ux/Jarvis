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
      events: calendar.getEvents(new Date(ask.from), new Date(ask.to)).filter(wanted).map(describe),
    };
  } catch (err) {
    reply = { jarvis: 1, error: String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(reply)).setMimeType(ContentService.MimeType.JSON);
}

function wanted(event) {
  return event.getMyStatus() !== CalendarApp.GuestStatus.NO;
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

// Adds one event. Asking twice for the same one (a retry) adds it once.
function addEvent(calendar, item) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var allDay = item.start.length === 10;
    var start = allDay ? localDay(item.start) : new Date(item.start);
    var end = allDay ? localDay(item.end) : new Date(item.end);
    var already = calendar.getEvents(start, end).some(function (event) { return event.getTag('jarvis') === item.id; });
    if (!already) {
      var event = allDay ? calendar.createAllDayEvent(item.title, start, end) : calendar.createEvent(item.title, start, end);
      event.setTag('jarvis', item.id);
      if (item.place) event.setLocation(item.place);
    }
    return 'ok';
  } catch (err) {
    return String(err);
  } finally {
    lock.releaseLock();
  }
}
