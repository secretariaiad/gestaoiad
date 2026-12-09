/**
 * Secretaria Virtual IAD v2.0 — Sincronizador Google Agenda (Pull-Verify)
 * 4 Calendários Temáticos:
 *  1. CALENDAR_ID_AULAS     -> IAD — Grade de Aulas
 *  2. CALENDAR_ID_RESERVAS  -> IAD — Reservas Pontuais de Salas
 *  3. CALENDAR_ID_ESPECIAIS -> IAD — Espaços Especiais (Galeria, Auditório, Estúdio, Cinema, etc.)
 *  4. CALENDAR_ID_REUNIOES  -> IAD — Reuniões de Órgãos e Eventos Institucionais
 *
 * Padrão Pull-Verify:
 *  - O frontend envia POST text/plain com { action, id, type } (sem preflight CORS).
 *  - Este script NUNCA confia cegamente nos dados recebidos: ele consulta o Supabase via
 *    SUPABASE_SERVICE_ROLE_KEY (em Script Properties) para confirmar status/dados reais.
 *  - Um gatilho automático (trigger) a cada 5 minutos chama syncPendingFromSupabase().
 */

const SPECIAL_ROOM_CODES = ['F01', 'F02', 'F04', 'F05', 'F06', 'J03', 'K02', 'K08'];

function getConfig_() {
  const props = PropertiesService.getScriptProperties();
  return {
    supabaseUrl: props.getProperty('SUPABASE_URL') || '',
    serviceRoleKey: props.getProperty('SUPABASE_SERVICE_ROLE_KEY') || '',
    calendars: {
      aulas: props.getProperty('CALENDAR_ID_AULAS') || '',
      reservas: props.getProperty('CALENDAR_ID_RESERVAS') || '',
      especiais: props.getProperty('CALENDAR_ID_ESPECIAIS') || '',
      reunioes: props.getProperty('CALENDAR_ID_REUNIOES') || ''
    }
  };
}

function supabaseFetch_(path, method, payload) {
  const cfg = getConfig_();
  if (!cfg.supabaseUrl || !cfg.serviceRoleKey) {
    throw new Error('Script Properties SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY não configuradas.');
  }
  const options = {
    method: method || 'get',
    contentType: 'application/json',
    headers: {
      apikey: cfg.serviceRoleKey,
      Authorization: 'Bearer ' + cfg.serviceRoleKey
    },
    muteHttpExceptions: true
  };
  if (payload !== undefined) {
    options.payload = JSON.stringify(payload);
  }
  const res = UrlFetchApp.fetch(cfg.supabaseUrl + '/rest/v1/' + path, options);
  const code = res.getResponseCode();
  const body = res.getContentText();
  if (code < 200 || code >= 300) {
    throw new Error('Supabase HTTP ' + code + ': ' + body);
  }
  return body ? JSON.parse(body) : null;
}

function resolveCalendarKey_(booking) {
  const cat = String(booking.event_category || '').toLowerCase();
  const room = String(booking.room_code || '').toUpperCase();
  if (cat === 'reuniao_orgao' || cat === 'evento_institucional') {
    return 'reunioes';
  }
  if (cat === 'espaco_especial' || SPECIAL_ROOM_CODES.indexOf(room) !== -1) {
    return 'especiais';
  }
  return 'reservas';
}

function buildDateTime_(dateStr, timeStr) {
  const cleanTime = (timeStr || '08:00').slice(0, 5);
  return new Date(dateStr + 'T' + cleanTime + ':00-03:00');
}

function syncSingleBooking_(bookingId) {
  const cfg = getConfig_();
  const rows = supabaseFetch_('v2_bookings?id=eq.' + encodeURIComponent(bookingId) + '&select=*', 'get');
  if (!rows || !rows.length) {
    return { ok: false, reason: 'Booking não encontrado no Supabase: ' + bookingId };
  }
  const b = rows[0];
  const calKey = b.google_calendar_key || resolveCalendarKey_(b);
  const calId = cfg.calendars[calKey];
  if (!calId) {
    return { ok: false, reason: 'Calendário não configurado para chave: ' + calKey };
  }

  const calendar = CalendarApp.getCalendarById(calId);
  if (!calendar) {
    return { ok: false, reason: 'CalendarApp não encontrou calendário: ' + calId };
  }

  const status = String(b.status || '').toLowerCase();

  // Remoção se cancelado/rejeitado
  if (status === 'cancelado' || status === 'rejeitado') {
    if (b.google_event_id) {
      try {
        const existing = calendar.getEventById(b.google_event_id);
        if (existing) existing.deleteEvent();
      } catch (err) {
        Logger.log('Aviso ao remover evento: ' + err);
      }
      supabaseFetch_('rpc/v2_mark_booking_synced', 'post', {
        p_booking_id: b.id,
        p_google_event_id: '',
        p_calendar_key: calKey
      });
    }
    return { ok: true, action: 'deleted', calendarKey: calKey };
  }

  if (status !== 'confirmado') {
    return { ok: true, action: 'skipped_non_confirmed', status: status };
  }

  const startDt = buildDateTime_(b.booking_date, b.start_time);
  const endDt = buildDateTime_(b.booking_date, b.end_time);
  const title = '[' + b.room_code + '] ' + (b.title || 'Reserva IAD');
  const description = [
    'Responsável: ' + (b.requester_name || '-'),
    b.requester_email ? 'E-mail: ' + b.requester_email : '',
    b.description ? 'Detalhes: ' + b.description : '',
    'ID Secretaria Virtual v2: ' + b.id
  ].filter(Boolean).join('\n');

  let eventObj = null;
  if (b.google_event_id) {
    try {
      eventObj = calendar.getEventById(b.google_event_id);
    } catch (e) {
      eventObj = null;
    }
  }

  if (eventObj) {
    eventObj.setTitle(title);
    eventObj.setTime(startDt, endDt);
    eventObj.setDescription(description);
    eventObj.setLocation('IAD/UFJF — Sala ' + b.room_code);
  } else {
    eventObj = calendar.createEvent(title, startDt, endDt, {
      description: description,
      location: 'IAD/UFJF — Sala ' + b.room_code
    });
  }

  const googleEventId = eventObj.getId();
  supabaseFetch_('rpc/v2_mark_booking_synced', 'post', {
    p_booking_id: b.id,
    p_google_event_id: googleEventId,
    p_calendar_key: calKey
  });

  return { ok: true, action: 'upserted', calendarKey: calKey, googleEventId: googleEventId };
}

/**
 * Sincroniza a Grade Semanal de Aulas (v2_classes) para o calendário IAD — Grade de Aulas
 * aplicando RRULE até o fim do semestre ativo e excluindo exceções (v2_class_exceptions).
 */
function syncClassesSemester() {
  const cfg = getConfig_();
  const calId = cfg.calendars.aulas;
  if (!calId) return { ok: false, reason: 'CALENDAR_ID_AULAS não configurado' };

  const calendar = CalendarApp.getCalendarById(calId);
  const semesters = supabaseFetch_('v2_semesters?is_active=eq.true&select=*', 'get');
  if (!semesters || !semesters.length) return { ok: false, reason: 'Nenhum semestre ativo' };

  const sem = semesters[0];
  const classes = (supabaseFetch_('v2_classes?active=eq.true&select=*', 'get') || []).filter(function (cls) {
    return !cls.semester_id || cls.semester_id === sem.id;
  });
  const exceptions = supabaseFetch_('v2_class_exceptions?status=eq.liberada&select=class_id,exception_date', 'get') || [];
  const excByClass = {};
  exceptions.forEach(function (ex) {
    if (!ex.class_id || !ex.exception_date) return;
    if (!excByClass[ex.class_id]) excByClass[ex.class_id] = [];
    excByClass[ex.class_id].push(String(ex.exception_date).slice(0, 10));
  });
  const dayOffset = { 'Segunda': 1, 'Terça': 2, 'Quarta': 3, 'Quinta': 4, 'Sexta': 5, 'Sábado': 6 };

  // Limpa janela do semestre para evitar duplicidades
  const semStart = new Date(sem.start_date + 'T00:00:00-03:00');
  const semEnd = new Date(sem.end_date + 'T23:59:59-03:00');
  const existing = calendar.getEvents(semStart, semEnd);
  existing.forEach(function (ev) {
    if (String(ev.getDescription() || '').indexOf('[IAD_V2_CLASS:') !== -1) {
      ev.deleteEvent();
    }
  });

  const semStartNoon = new Date(sem.start_date + 'T12:00:00-03:00');
  const endRecurrence = new Date(sem.end_date + 'T23:59:59-03:00');
  let created = 0;

  classes.forEach(function (cls) {
    const targetDow = dayOffset[cls.day_of_week];
    if (!targetDow) return;

    const firstDate = new Date(semStartNoon.getTime());
    while (firstDate.getDay() !== targetDow) {
      firstDate.setDate(firstDate.getDate() + 1);
    }
    const isoFirst = Utilities.formatDate(firstDate, 'America/Sao_Paulo', 'yyyy-MM-dd');
    const startDt = buildDateTime_(isoFirst, cls.start_time);
    const endDt = buildDateTime_(isoFirst, cls.end_time);

    const recurrence = CalendarApp.newRecurrence().addWeeklyRule().until(endRecurrence);
    const holidays = Array.isArray(sem.holidays) ? sem.holidays : [];
    const excludedSet = {};
    holidays.forEach(function (h) { excludedSet[String(h).slice(0, 10)] = true; });
    (excByClass[cls.id] || []).forEach(function (d) { excludedSet[d] = true; });
    Object.keys(excludedSet).forEach(function (exDate) {
      recurrence.addDateExclusion(new Date(exDate + 'T12:00:00-03:00'));
    });

    calendar.createEventSeries(
      '[' + cls.room_code + '] ' + cls.subject,
      startDt,
      endDt,
      recurrence,
      {
        location: 'IAD/UFJF — Sala ' + cls.room_code,
        description: 'Docente: ' + (cls.professor || '-') + '\nDepartamento: ' + (cls.department || '-') + '\n[IAD_V2_CLASS:' + cls.id + ']'
      }
    );
    created++;
  });

  return { ok: true, createdSeries: created, semester: sem.title };
}

/**
 * Gatilho automático a cada 5 minutos: reconcilia reservas pendentes de sincronização.
 */
function syncPendingFromSupabase() {
  const bookings = supabaseFetch_(
    'v2_bookings?or=(and(status.eq.confirmado,or(google_event_id.is.null,google_event_id.eq.)),and(status.in.(cancelado,rejeitado),google_event_id.neq.))&select=id&limit=40',
    'get'
  ) || [];

  const results = [];
  bookings.forEach(function (b) {
    try {
      results.push({ id: b.id, res: syncSingleBooking_(b.id) });
    } catch (err) {
      results.push({ id: b.id, error: String(err) });
    }
  });
  return results;
}

/**
 * Endpoint Web App (POST text/plain sem preflight CORS)
 */
function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    let result = { ok: true, message: 'Ação ignorada' };

    if (body.action === 'sync_classes') {
      result = syncClassesSemester();
    } else if (body.action === 'reconcile') {
      result = syncPendingFromSupabase();
    } else if (body.id) {
      result = syncSingleBooking_(body.id);
    }

    return ContentService
      .createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doGet() {
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, service: 'Secretaria Virtual IAD v2.0 Google Calendar Sync' }))
    .setMimeType(ContentService.MimeType.JSON);
}
