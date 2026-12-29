import { count, eq, min } from 'drizzle-orm';
import { countryOf, type Ctx } from '../../kernel/app.ts';
import { roles, users } from '../../modules/auth/schema.ts';
import { registers } from '../../modules/cash/schema.ts';
import { fiscalConfig, posSerial } from './config.ts';
import { DSFINVK_24 } from './dsfinvk-tables.ts';
import { fiscalOutages, fiscalRecords } from './schema.ts';
import { validUntil } from './todo.ts';

/**
 * ELSTER bildirimi için bilgi sayfası ve usul belgesi (Verfahrensdokumentation) taslağı.
 * Alman vergi dairesine yönelik olduğundan yalnız Almancadır.
 */
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const TSE_NAMES: Record<string, string> = { 'de-fiskaly': 'fiskaly SIGN DE (Cloud-TSE)', 'de-epson': 'Epson TSE (Hardware-TSE im Belegdrucker)', simulator: 'Simulator (keine zertifizierte TSE)', none: 'keine TSE verbunden' };
const OPEN = '<span class="open">bitte ergänzen</span>';

export function documentationHtml(ctx: Ctx): string {
  const { app, db } = ctx;
  const venue = app.settings.get('venue');
  const { business, modules, epson } = fiscalConfig(app);
  const { adapter } = app.settings.get('fiscal');
  const copies = app.backup.targets().filter((t) => t.active).map((t) => t.name);
  const backup = app.settings.get('backup');
  const { timeZone } = countryOf(app);
  const date = (ms: number | null | undefined) => (ms ? new Intl.DateTimeFormat('de-DE', { timeZone, dateStyle: 'medium' }).format(ms) : null);
  const day = (iso: string) => (iso ? iso.split('-').reverse().join('.') : null);
  const value = (v: unknown) => (v ? esc(v) : OPEN);
  const table = (rows: [string, string][]) => `<table>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join('')}</table>`;
  const address = [business.street, `${business.zip} ${business.city}`.trim()].filter(Boolean).join(', ') || venue.address;
  const staff = db.select({ name: roles.name, n: count(users.id) }).from(roles).leftJoin(users, eq(users.roleId, roles.id)).groupBy(roles.id).orderBy(roles.sort).all();
  const first = (id: string) => db.select({ at: min(fiscalRecords.finishedAt) }).from(fiscalRecords).where(eq(fiscalRecords.adapter, id)).get()?.at;
  const outages = db.select({ n: count() }).from(fiscalOutages).get()?.n ?? 0;
  const list = (items: string[]) => `<ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul>`;
  const training = app.fiscal.training;

  return `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Kassendokumentation – ${esc(venue.name)}</title>
<style>
body{font:15px/1.5 system-ui,sans-serif;color:#14202b;background:#fff;max-width:820px;margin:0 auto;padding:24px 16px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:19px;margin:32px 0 8px}h3{font-size:16px;margin:20px 0 4px}p{margin:6px 0}
table{border-collapse:collapse;width:100%;margin:8px 0}th,td{border:1px solid #c8d0d8;padding:6px 10px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{width:38%;font-weight:600;background:#f4f6f8}
.note{border:2px solid #14202b;padding:10px 14px;margin:16px 0;font-weight:600}.open{background:#ffe9a8;padding:0 4px}ul{margin:6px 0;padding-left:22px}
@media print{body{padding:0;font-size:11pt}h2{break-after:avoid}table,li{break-inside:avoid}}
</style></head><body>
<h1>Kassendokumentation</h1>
<p>${esc(venue.legalName || venue.name)}, Stand ${esc(date(ctx.now))}</p>
<p class="note">Entwurf. Dieses Dokument wurde automatisch aus den Einstellungen des Kassenprogramms erstellt und ist keine Steuer- oder Rechtsberatung. Es muss vor der Verwendung von einer Steuerberaterin oder einem Steuerberater geprüft, ergänzt und freigegeben werden. Gelb markierte Stellen sind offen.</p>
${training ? '<p class="note">Zurzeit ist keine zertifizierte TSE in Betrieb. Alle Verkäufe gelten als Schulung; das Programm darf so nicht für echte Verkäufe benutzt werden.</p>' : ''}

<h2>Teil A: Angaben für die Mitteilung nach § 146a Abs. 4 AO (ELSTER)</h2>
<p>Die Mitteilung wird im ELSTER-Portal mit dem Formular „Mitteilung über elektronische Aufzeichnungssysteme (§ 146a Abs. 4 AO)“ abgegeben. Sie ist innerhalb eines Monats nach Anschaffung oder Außerbetriebnahme fällig. Das Programm übermittelt nichts selbst.</p>
<h3>Steuerpflichtiger und Betriebsstätte</h3>
${table([['Name', value(venue.legalName || venue.name)], ['Steuernummer', value(business.taxNumber || venue.taxNumber)], ['USt-IdNr.', value(business.vatId)], ['Wirtschafts-Identifikationsnummer (falls vergeben)', business.economicId ? esc(business.economicId) : '–'], ['Bezeichnung der Betriebsstätte', value(venue.name)], ['Anschrift der Betriebsstätte', value(address)]])}
<h3>Elektronisches Aufzeichnungssystem</h3>
${table([['Art', 'Computergestütztes Kassensystem'], ['Anzahl der Systeme in der Betriebsstätte', '1 (ein Server; Bediengeräte greifen nur per Browser zu)'], ['Hersteller / Modell', 'ubiPos / ubiPos Server'], ['Software und Version', `ubiPos ${esc(app.config.version)}`], ['Seriennummer', esc(posSerial(app))], ['Datum der Anschaffung', value(day(business.purchasedOn))], ['Datum der Außerbetriebnahme', '–'], ['Mitteilung abgegeben am', value(day(business.reportedOn))]])}
<p>Ob Bediengeräte (Telefone, Tablets) einzeln anzugeben sind, klären Sie bitte mit Ihrer Steuerberatung: Bei Verbundsystemen mit mehreren Geräten an einer TSE ist jedes zugeordnete Gerät mitzuteilen (AEAO zu § 146a, Nr. 1.16.2.4); Geräte ohne Kassenfunktion sind ausgenommen (Nr. 2.6).</p>
<h3>Technische Sicherheitseinrichtung (TSE)</h3>
${modules.length ? modules.map((m) => table([['Art der TSE', esc(TSE_NAMES[m.adapter] ?? m.adapter)], ['Seriennummer der TSE', esc(m.serial)], ['BSI-Zertifizierungs-ID', value(m.certId)], ['Zertifikat gültig bis', value(date(validUntil(m.certificate)))], ['In Betrieb seit', value(date(first(m.adapter)))], ['Aktuell in Benutzung', m.adapter === adapter ? 'ja' : 'nein']])).join('') : `<p>${esc(TSE_NAMES[adapter] ?? adapter)}</p>`}

<h2>Teil B: Verfahrensdokumentation (Entwurf)</h2>
<h3>1. Allgemeine Beschreibung</h3>
<p>Der Betrieb erfasst Bestellungen, Zahlungen und Kassenbewegungen mit ubiPos. Das Programm läuft auf einem Computer im Betrieb. Kasse, Bediengeräte und Küchenbildschirme verbinden sich über das lokale Netz. Die Daten liegen in einer Datenbank auf diesem Computer.</p>
${table([['Verantwortlich für die Kasse', OPEN], ['Kassenplätze', esc(db.select().from(registers).all().filter((r) => !r.archivedAt).map((r) => r.name).join(', '))], ['Rollen (Personen)', esc(staff.map((r) => `${r.name} (${r.n})`).join(', '))], ['Beginn des Geschäftstags', `${String(Math.floor(venue.dayStartMinutes / 60)).padStart(2, '0')}:${String(venue.dayStartMinutes % 60).padStart(2, '0')} Uhr`]])}
<h3>2. Anwenderdokumentation</h3>
${list([
    'Jede Person meldet sich mit eigener PIN an. Rechte sind je Rolle vergeben; Storno, Rabatt, Rückzahlung und Tagesabschluss können die Freigabe einer berechtigten Person verlangen.',
    'Eine Bestellung wird beim Senden an die Küche gespeichert und als Vorgang „Bestellung-V1“ signiert.',
    'Gesendete Positionen werden nicht gelöscht. Ein Storno ist ein eigener Eintrag mit Grund, Person und Zeit und wird mit negativer Menge signiert.',
    'Bei der Zahlung entsteht eine Rechnung mit fortlaufender Nummer. Sie wird als „Kassenbeleg-V1“ signiert und der Beleg wird gedruckt. Mit einer zertifizierten TSE lässt sich der Belegdruck nicht abschalten (§ 146a Abs. 2 AO).',
    'Rückzahlungen sind eigene Belege mit negativen Beträgen und verweisen auf den ursprünglichen Beleg.',
    'Anfangsbestand, Einlagen, Entnahmen, Ausgaben und Bankeinzahlungen werden einzeln mit Grund erfasst. Beim Kassensturz wird der gezählte Betrag eingegeben; Differenzen werden gespeichert.',
    'Der Tagesabschluss (Z) hat eine lückenlose Nummer und kann danach nicht mehr geändert werden.',
  ])}
<h3>3. Technische Systemdokumentation</h3>
${list([
    'Beträge werden als ganze Cent gespeichert; Steuern werden je Steuersatz aus der Bruttosumme der Rechnung berechnet.',
    'Jeder Vorgang wird zusammen mit seinem Protokolleintrag in einer einzigen Datenbanktransaktion geschrieben. Das Protokoll nennt Zeit, Person, freigebende Person und Gerät.',
    'Rechnungen, Tagesabschlüsse, TSE-Einträge und Protokoll sind in der Datenbank gegen Löschen geschützt.',
    `Signierung: ${esc(TSE_NAMES[adapter] ?? adapter)}${adapter === 'de-epson' && epson?.development ? ' – Entwicklermodul ohne Zertifikat' : ''}. Transaktionsnummer, Signaturzähler, Zeitpunkte und Signatur werden zu jedem Vorgang gespeichert und auf dem Beleg gedruckt, zusätzlich als QR-Code.`,
    `Export für die Finanzverwaltung: DSFinV-K ${DSFINVK_24.version} und TAR-Export der TSE, beide in den Einstellungen unter „Steuergerät“.`,
  ])}
<h3>4. Betriebsdokumentation</h3>
${list([
    `Datensicherung: täglich ab ${String(backup.hour).padStart(2, '0')}:00 Uhr und nach jedem Tagesabschluss, die letzten ${backup.keep} Sicherungen bleiben erhalten${copies.length ? `, Kopien nach: ${esc(copies.join(', '))}` : ''}.`,
    `Aufbewahrung: Kassendaten, DSFinV-K-Exporte und TSE-Exporte werden mindestens für die Frist des § 147 AO lesbar aufbewahrt. Ort und verantwortliche Person: ${OPEN}.`,
    `Ausfall der TSE: Der Verkauf läuft weiter. Der Beleg trägt den Hinweis „TSE ausgefallen“, Beginn, Ende und Grund werden automatisch gespeichert (bisher ${outages}). Während des Ausfalls erfasste Vorgänge werden nicht nachträglich signiert.`,
    `Ausfall der Kasse: Verkäufe werden auf Papier erfasst und danach nachgetragen. Ablage der Papierbelege: ${OPEN}.`,
    `Programmaktualisierungen werden mit Datum und Version festgehalten. Verantwortlich: ${OPEN}.`,
  ])}
<h3>5. Internes Kontrollsystem</h3>
${table([['Prüfung des Tagesabschlusses', OPEN], ['Prüfung von Stornos und Rückzahlungen', OPEN], ['Regelmäßige Probe der Datensicherung', OPEN], ['Einweisung des Personals', OPEN]])}
<h3>6. Freigabe und Änderungen</h3>
${table([['Geprüft durch (Steuerberatung)', OPEN], ['Freigegeben am', OPEN], ['Gültig ab', OPEN]])}
</body></html>`;
}
