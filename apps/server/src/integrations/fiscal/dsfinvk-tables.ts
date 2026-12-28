/**
 * DSFinV-K dosya ve sütun tanımları. Resmî paketteki index.xml'den üretildi (Bundeszentralamt für Steuern):
 * https://www.bzst.de/SharedDocs/Downloads/DE/Aussenpruefung/dsfinv_k_v_2_4.zip
 */
export interface AuditTable {
  url: string;
  name: string;
  description: string;
  /** [ad, tür, açıklama]; tür: metinde en fazla uzunluk, sayıda `n` + ondalık basamak. */
  columns: readonly (readonly [name: string, type: string, description: string])[];
}
export interface AuditFormat {
  version: string;
  tables: readonly AuditTable[];
  dtd: { name: string; text: string };
}

const TABLES_24: readonly AuditTable[] = [
  { url: 'cashpointclosing.csv', name: 'Stamm_Abschluss', description: 'cashpointclosing.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['Z_BUCHUNGSTAG', '25', 'Vom Erstellungsdatum abweichender Verbuchungstag'],
    ['TAXONOMIE_VERSION', '10', 'Version der DFKA-Taxonomie-Kasse'],
    ['Z_START_ID', '40', 'Erste BON_ID im Abschluss'],
    ['Z_ENDE_ID', '40', 'Letzte BON_ID im Abschluss'],
    ['NAME', '60', 'Name des Unternehmens'],
    ['STRASSE', '60', 'Straße'],
    ['PLZ', '10', 'Postleitzahl'],
    ['ORT', '62', 'Ort'],
    ['LAND', '3', 'Land'],
    ['STNR', '20', 'Steuernummer des Unternehmens'],
    ['USTID', '15', 'USTID'],
    ['Z_SE_ZAHLUNGEN', 'n2', 'Summe aller Zahlungen'],
    ['Z_SE_BARZAHLUNGEN', 'n2', 'Summe aller Barzahlungen'],
  ] },
  { url: 'location.csv', name: 'Stamm_Orte', description: 'location.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['LOC_NAME', '60', 'Name des Standortes'],
    ['LOC_STRASSE', '60', 'Straße'],
    ['LOC_PLZ', '10', 'Postleitzahl'],
    ['LOC_ORT', '62', 'Ort'],
    ['LOC_LAND', '3', 'Land'],
    ['LOC_USTID', '15', 'USTID'],
  ] },
  { url: 'cashregister.csv', name: 'Stamm_Kassen', description: 'cashregister.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['KASSE_BRAND', '50', 'Marke der Kasse'],
    ['KASSE_MODELL', '50', 'Modellbezeichnung'],
    ['KASSE_SERIENNR', '70', 'Seriennummer der Kasse'],
    ['KASSE_SW_BRAND', '50', 'Markenbezeichnung der Software'],
    ['KASSE_SW_VERSION', '50', 'Version der Software'],
    ['KASSE_BASISWAEH_CODE', '3', 'Basiswährung der Kasse'],
    ['KEINE_UST_ZUORDNUNG', '1', 'UmsatzsteuerNichtErmittelbar (bei späterem Zahlungseingang)'],
  ] },
  { url: 'slaves.csv', name: 'Stamm_Terminals', description: 'slaves.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['TERMINAL_ID', '50', 'ID des Terminals'],
    ['TERMINAL_BRAND', '50', 'Marke der Terminals'],
    ['TERMINAL_MODELL', '50', 'Modellbezeichnung des Terminals'],
    ['TERMINAL_SERIENNR', '70', 'Seriennummer des Terminals'],
    ['TERMINAL_SW_BRAND', '50', 'Markenbezeichnung der Software'],
    ['TERMINAL_SW_VERSION', '50', 'Version der Software'],
  ] },
  { url: 'pa.csv', name: 'Stamm_Agenturen', description: 'pa.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['AGENTUR_ID', 'n', 'ID der Agentur'],
    ['AGENTUR_NAME', '60', 'Name des Auftraggebers'],
    ['AGENTUR_STRASSE', '60', 'Straße'],
    ['AGENTUR_PLZ', '10', 'Postleitzahl'],
    ['AGENTUR_ORT', '62', 'Ort'],
    ['AGENTUR_LAND', '3', 'Land'],
    ['AGENTUR_STNR', '20', 'Steuernummer des Auftraggebers'],
    ['AGENTUR_USTID', '15', 'USTID des Auftraggebers'],
  ] },
  { url: 'tse.csv', name: 'Stamm_TSE', description: 'tse.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['TSE_ID', 'n', 'ID der TSE - wird nur zur Referenzierung innerhalb eines Kassenabschlusses verwendet'],
    ['TSE_SERIAL', '68', 'Seriennummer der TSE (Entspricht laut TR-03153 Abschnitt 7.5. dem Hashwert des im Zertifikat enthaltenen Schlüssels in Octet-String-Darstellung)'],
    ['TSE_SIG_ALGO', '21', 'Der von der TSE verwendete Signaturalgo-rithmus'],
    ['TSE_ZEITFORMAT', '31', 'Das von der TSE verwendete Format für die Log-Time - \'unixTime\', \'utcTime\' = YYMMDDhhmmZ, \'utcTimeWithSeconds\' = YYMMDDhhmmssZ, \'generalizedTime\' = YYYYMMDDhhmmssZ, \'generalizedTimeWithMilliseconds\' = YYYYMMDDhhmmss.fffZ'],
    ['TSE_PD_ENCODING', '5', 'Das Text-Encoding der ProcessData (UTF-8 oder ASCII)'],
    ['TSE_PUBLIC_KEY', '512', 'Öffentlicher Schlüssel - extrahiert aus dem Zertifikat der TSE - in base64-Codierung'],
    ['TSE_ZERTIFIKAT_I', '1000', 'Erste 1000 Zeichen des base64-codierten Zertifikats der TSE (in base64-Codierung)'],
    ['TSE_ZERTIFIKAT_II', '1000', 'Ggf. Rest des base64-codierten Zertifikats der TSE (in base64-Codierung)'],
  ] },
  { url: 'vat.csv', name: 'Stamm_USt', description: 'vat.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['UST_SCHLUESSEL', 'n', 'ID des Umsatzsteuersatzes'],
    ['UST_SATZ', 'n2', 'Prozentsatz'],
    ['UST_BESCHR', '55', 'Beschreibung'],
  ] },
  { url: 'businesscases.csv', name: 'Z_GV_Typ', description: 'businesscases.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['GV_TYP', '30', 'Geschäftsvorfall-Art'],
    ['GV_NAME', '40', 'Name des Geschäftsvorfalls'],
    ['AGENTUR_ID', 'n', 'ID der Agentur'],
    ['UST_SCHLUESSEL', 'n', 'ID des USt-Satzes'],
    ['Z_UMS_BRUTTO', 'n5', 'Bruttoumsatz'],
    ['Z_UMS_NETTO', 'n5', 'Nettoumsatz'],
    ['Z_UST', 'n5', 'Umsatzsteuer'],
  ] },
  { url: 'payment.csv', name: 'Z_Zahlart', description: 'payment.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['ZAHLART_TYP', '25', 'Typ der Zahlart'],
    ['ZAHLART_NAME', '60', 'Name der Zahlart'],
    ['Z_ZAHLART_BETRAG', 'n2', 'Betrag'],
  ] },
  { url: 'cash_per_currency.csv', name: 'Z_Waehrungen', description: 'cash_per_currency.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['ZAHLART_WAEH', '3', 'Währung'],
    ['ZAHLART_BETRAG_WAEH', 'n2', 'Betrag'],
  ] },
  { url: 'transactions.csv', name: 'Bonkopf', description: 'transactions.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['BON_ID', '40', 'Vorgangs-ID'],
    ['BON_NR', 'n', 'Bonnummer'],
    ['BON_TYP', '30', 'Bontyp'],
    ['BON_NAME', '60', 'Zusatz-Beschreibung zum Bontyp'],
    ['TERMINAL_ID', '50', 'ID des Erfassungsterminals'],
    ['BON_STORNO', '1', 'Storno-Kennzeichen'],
    ['BON_START', '30', 'Zeitpunkt des Vorgangsstarts'],
    ['BON_ENDE', '30', 'Zeitpunkt der Vorgangsbeendigung'],
    ['BEDIENER_ID', '50', 'Bediener-ID'],
    ['BEDIENER_NAME', '50', 'Bediener-Name'],
    ['UMS_BRUTTO', 'n2', 'Brutto-Gesamtumsatz'],
    ['KUNDE_NAME', '50', 'Name des Leistungsempfängers'],
    ['KUNDE_ID', '50', 'Kundennummer des Leistungsempfängers'],
    ['KUNDE_TYP', '50', 'Art des Leistungsempfängers (z. B. Mitarbeiter)'],
    ['KUNDE_STRASSE', '60', 'Straße und Hausnummer des Leistungsempfängers'],
    ['KUNDE_PLZ', '10', 'PLZ des Leistungsempfängers'],
    ['KUNDE_ORT', '62', 'Ort des Leistungsempfängers'],
    ['KUNDE_LAND', '3', 'Land des Leistungsempfängers'],
    ['KUNDE_USTID', '15', 'UStID des Leistungsempfängers'],
    ['BON_NOTIZ', '255', 'Zusätzliche Informationen zum Bonkopf'],
  ] },
  { url: 'datapayment.csv', name: 'Bonkopf_Zahlarten', description: 'datapayment.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['BON_ID', '40', 'Vorgangs-ID'],
    ['ZAHLART_TYP', '25', 'Typ der Zahlart'],
    ['ZAHLART_NAME', '60', 'Name der Zahlart'],
    ['ZAHLWAEH_CODE', '3', 'Währungscode'],
    ['ZAHLWAEH_BETRAG', 'n2', 'Betrag in Fremdwährung'],
    ['BASISWAEH_BETRAG', 'n2', 'Betrag in Basiswährung (i.d.R. EUR)'],
  ] },
  { url: 'lines.csv', name: 'Bonpos', description: 'lines.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['BON_ID', '40', 'Vorgangs-ID'],
    ['POS_ZEILE', '50', 'Zeilennummer'],
    ['GUTSCHEIN_NR', '50', 'Gutschein-Nr.'],
    ['ARTIKELTEXT', '255', 'Artikeltext'],
    ['POS_TERMINAL_ID', '50', 'ID des POS-Terminals'],
    ['GV_TYP', '30', 'Geschäftsvorfall-Art'],
    ['GV_NAME', '40', 'Name des Geschäftsvorfalls'],
    ['INHAUS', '1', 'Verzehr an Ort und Stelle'],
    ['P_STORNO', '1', 'Positionsstorno-Kennzeichnung'],
    ['AGENTUR_ID', 'n', 'ID der Agentur'],
    ['ART_NR', '50', 'Artikelnummer'],
    ['GTIN', '50', 'GTIN'],
    ['WARENGR_ID', '40', 'Warengruppen-ID'],
    ['WARENGR', '50', 'Bezeichnung Warengruppe'],
    ['MENGE', 'n3', 'Menge'],
    ['FAKTOR', 'n3', 'Faktor, z. B. Gebindegrößen'],
    ['EINHEIT', '50', 'Maßeinheit, z. B. kg, Liter oder Stück'],
    ['STK_BR', 'n5', 'Preis pro Einheit inkl. USt'],
  ] },
  { url: 'itemamounts.csv', name: 'Bonpos_Preisfindung', description: 'itemamounts.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['BON_ID', '40', 'Vorgangs-ID'],
    ['POS_ZEILE', '50', 'Zeilennummer'],
    ['TYP', '20', 'Basispreis, Rabatt oder Zuschlag'],
    ['UST_SCHLUESSEL', 'n', 'ID des USt-Satzes'],
    ['PF_BRUTTO', 'n5', 'Bruttoumsatz'],
    ['PF_NETTO', 'n5', 'Nettoumsatz'],
    ['PF_UST', 'n5', 'Umsatzsteuer'],
  ] },
  { url: 'subitems.csv', name: 'Bonpos_Zusatzinfo', description: 'subitems.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['BON_ID', '40', 'Vorgangs-ID'],
    ['POS_ZEILE', '50', 'Zeilennummer'],
    ['ZI_ART_NR', '50', 'Artikelnummer'],
    ['ZI_GTIN', '50', 'GTIN'],
    ['ZI_NAME', '60', 'Artikelbezeichnung'],
    ['ZI_WARENGR_ID', '40', 'Warengruppen-ID'],
    ['ZI_WARENGR', '50', 'Bezeichnung Warengruppe'],
    ['ZI_MENGE', 'n3', 'Menge'],
    ['ZI_FAKTOR', 'n3', 'Faktor, z. B. Gebindegrößen'],
    ['ZI_EINHEIT', '50', 'Maßeinheit, z. B. kg, Liter oder Stück'],
    ['ZI_UST_SCHLUESSEL', 'n', 'ID USt-Satz des Basispreises'],
    ['ZI_BASISPREIS_BRUTTO', 'n5', 'Basispreis brutto'],
    ['ZI_BASISPREIS_NETTO', 'n5', 'Basispreis netto'],
    ['ZI_BASISPREIS_UST', 'n5', 'Basispreis USt'],
  ] },
  { url: 'transactions_tse.csv', name: 'TSE_Transaktionen', description: 'transactions_tse.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['BON_ID', '40', 'Vorgangs-ID'],
    ['TSE_ID', 'n', 'Die Id der für eine Transaktion verwendeten TSE'],
    ['TSE_TANR', 'n', 'Die Transaktionsnummer der TSE-Transaktion'],
    ['TSE_TA_START', '30', 'Die Log-Time der StartTransaction-Operation'],
    ['TSE_TA_ENDE', '30', 'Die Log-Time der FinishTransaction-Operation'],
    ['TSE_TA_VORGANGSART', '30', 'Der processType der FinishTransaction-Operation'],
    ['TSE_TA_SIGZ', 'n', 'Der Signaturzähler der FinishTransaction-Operation'],
    ['TSE_TA_SIG', '512', 'Die Signatur der FinishTransaction-Operation'],
    ['TSE_TA_FEHLER', '200', 'Beschreibung des TSE-Ausfalls oder Fehlers'],
    ['TSE_VORGANGSDATEN', '1000', 'An die zertifizierte technische Sicherheitseinrichtung übergebene Daten des Vorgangs (optional)'],
  ] },
  { url: 'transactions_vat.csv', name: 'Bonkopf_USt', description: 'transactions_vat.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['BON_ID', '40', 'Vorgangs-ID'],
    ['UST_SCHLUESSEL', 'n', 'ID des USt-Satzes'],
    ['BON_BRUTTO', 'n5', 'Bruttoumsatz'],
    ['BON_NETTO', 'n5', 'Nettoumsatz'],
    ['BON_UST', 'n5', 'Umsatzsteuer'],
  ] },
  { url: 'lines_vat.csv', name: 'Bonpos_USt', description: 'lines_vat.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['BON_ID', '40', 'Vorgangs-ID'],
    ['POS_ZEILE', '50', 'Zeilennummer'],
    ['UST_SCHLUESSEL', 'n', 'ID des USt-Satzes'],
    ['POS_BRUTTO', 'n5', 'Bruttoumsatz'],
    ['POS_NETTO', 'n5', 'Nettoumsatz'],
    ['POS_UST', 'n5', 'Umsatzsteuer'],
  ] },
  { url: 'allocation_groups.csv', name: 'Bonkopf_AbrKreis', description: 'allocation_groups.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['BON_ID', '40', 'Vorgangs-ID'],
    ['ABRECHNUNGSKREIS', '50', 'z. B. Tischnummer'],
  ] },
  { url: 'references.csv', name: 'Bon_Referenzen', description: 'references.csv', columns: [
    ['Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['Z_ERSTELLUNG', '30', 'Zeitpunkt des Kassenabschlusses'],
    ['Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['BON_ID', '40', 'Vorgangs-ID'],
    ['POS_ZEILE', '50', 'Zeilennummer des referenzierenden Vorgangs (nicht bei Verweis aus einem Bonkopf heraus)'],
    ['REF_TYP', '20', 'Art der Referenz'],
    ['REF_NAME', '40', 'Beschreibung bei Art “ExterneSonstige”'],
    ['REF_DATUM', '30', 'Datum des Kassenabschlusses'],
    ['REF_Z_KASSE_ID', '50', 'ID der (Abschluss-) Kasse'],
    ['REF_Z_NR', 'n', 'Nr. des Kassenabschlusses'],
    ['REF_BON_ID', '40', 'Vorgangs-ID'],
  ] },
];

/** GDPdU tanım dosyası; içeriği değiştirilmeden pakete konur. */
const DTD_2004 = `<?xml version="1.0" encoding="UTF-8"?>
<!--Versions available:
1.1 (August-01-2002)

1.2 (June-01-2003)
  New Element Alias

1.3 (November-01-2003)
  New Element Extension

1.4 (May-01-2004)
  New Element AcceptNoTables
  <Table> is now optional

1.5 (September-01-2004)
  Updated the ForeignKey and Alias elements so they allow
  multiple Alias elements per ForeignKey. This allows one to use alias
  elements for a Composite key.

  Example:

  <ForeignKey>
    <Name>Order</Name>
    <Name>Customer</Name>
    <References>Orders</References>
    <Alias>
      <From>Order</From>
      <To>OrderId</To>
    </Alias>
    <Alias>
      <From>Customer</From>
      <To>CustomerId</To>
    </Alias>
-->

<!-- Start Simple Types -->

<!-- Supplementary Vocabulary -->
<!ELEMENT Version (#PCDATA)>
<!ELEMENT Location (#PCDATA)>
<!ELEMENT Comment (#PCDATA)>
<!ELEMENT Length (#PCDATA)>
<!ELEMENT References (#PCDATA)>
<!ELEMENT From (#PCDATA)>
<!ELEMENT To (#PCDATA)>

<!-- Sometimes, it is desirable to have a <Media> with
     no tables.

     Example:
       An extension might provide metadata
       that describes all tax-relevant data.

     This option is turned off by default. -->
<!ELEMENT AcceptNoTables (#PCDATA)>

<!-- Use Alias to reference columns with different names in
     a ForeignKey element. These Alias elements are optional.

     The following rules apply to the Alias element:
       - One Alias can be used per ForeignKey.
       - Alias elements can appear in any order.

     Example:
       Table Orders has a primary key OrderId
       Table Accounts has a foreign key Order.

       You can use the Alias element to specify Order references OrderId.

       <ForeignKey>
          <Name>Order</Name>
          <Name>Customer</Name>
          <References>Orders</References>
          <Alias>
            <From>Order</From>
            <To>OrderId</To>
          </Alias>
        </ForeignKey> -->
<!ELEMENT Alias (From, To)>

<!-- Specifying a maximum length for a VariableLength column can
     reduce a VariableLength tables' import time. If MaxLength
	 is not specified then we parse URL to determine the MaxLength
	 for each column.

	 * Only applies to VariableLength tables. -->
<!ELEMENT MaxLength (#PCDATA)>

<!-- Specifies which character (if any) encapsulates a
     VariableLength AlphaNumeric column.

	 Doublequote is the default TextEncapsulator "

	 * Only applies to VariableLength tables. (Optional) -->
<!ELEMENT TextEncapsulator (#PCDATA)>

<!-- Specifies how many	digits appear to the right of the decimal symbol.

	 CAUTION: Results are undefined when importing numeric data with
	          greater Accuracy than the Accuracy defined in index.xml

			  For example trying to import the value 1000,25 with an
			  accuracy of 0 might result in 1000 or an error. This
			  behavior is specific to the implementation.

	 Zero is the default Accuracy '0' (Optional)
-->
<!ELEMENT Accuracy (#PCDATA)>

<!-- The decimal place is not always stored with numbers. If each number
     is supposed to have decimal places use ImpliedAccuracy -->
<!ELEMENT ImpliedAccuracy (#PCDATA)>

<!-- Enables you to change how GDPdU displays dates.
	 DD.MM.YYYY is the default Format -->
<!ELEMENT Format (#PCDATA)>

<!-- Specifies the symbol that indicates decimal values.
     Comma is the default DecimalSymbol. ','
	 Specified once per Table. -->
<!ELEMENT DecimalSymbol (#PCDATA)>

<!-- Specifies the symbol that groups the digits in large numbers.
     Dot is the default DigitGroupingSymbol or ThousandsSeperator. '.'
	 Specified once per Table -->
<!ELEMENT DigitGroupingSymbol (#PCDATA)>

<!-- Command(s) are executed in the following manner
      * before the import process
	  * after the import process
	  * before a Media is imported
	  * after a Media is imported
-->
<!ELEMENT Command (#PCDATA)>

<!-- Only the file protocol is supported at this time.

     * The standard uses relative URLs.

	 Absolute URLs are not allowed. The following are all invalid:
	 * http://www.somewhere.com/data/Accounts.dat
	 * ftp://ftp.somewhere.com/data/Accounts.dat
	 * file://localhost/Accounts.dat
     * file:///Accounts.dat

	 The following are valid examples
	  * Accounts.dat
      * data/Accounts.dat
      * data/january/Accounts.dat
      * ../Accounts.dat
-->
<!ELEMENT URL (#PCDATA)>

<!-- Textual description of specified element (Optional) -->
<!ELEMENT Description (#PCDATA)>

<!-- The logical name of specified element.
     Sometimes referred to business name.

	 If missing, URL will be used in place of Name. -->
<!ELEMENT Name (#PCDATA)>

<!-- Y2K Window Any year before Epoch is 2000+
     Default value 30.  -->
<!ELEMENT Epoch (#PCDATA)>

<!-- Element(s) that separate columns or records.
     Semicolon is the default ColumnDelimiter. ';'
	 CRLF or &#13;&#10; is the default RecordDelimiter. -->
<!ELEMENT ColumnDelimiter (#PCDATA)>
<!ELEMENT RecordDelimiter (#PCDATA)>

<!-- The number of bytes skipped before reading of URL commences.
     Zero is the default when not specified. '0'
-->
<!ELEMENT SkipNumBytes (#PCDATA)>

<!-- End Simple Types -->
<!-- Start Complex Types -->

<!-- Use Extension when you want to add application
     specific functionality to the existing standard.

     Name - the extension name or identifier.
     URL  - the supplementary .xml file that corresponds to the
            extension.

     An application that extends the standard should scan the
     Dataset element for the presence of zero or more Extension
     elements. The application can use the Name element to identify
     the extension.

     When choosing a name for your extension, do not choose a common
     name. This will reduce undefined results for name conflicts.

     It is possible that future extensions will be ratified as
     mandatory to meet GDPdU guidelines. -->
<!ELEMENT Extension (Name, URL)>

<!-- Self-explanatory -->
<!ELEMENT Range (From, (To | Length)?)>
<!ELEMENT FixedRange (From, (To | Length))>

<!-- The document element -->
<!ELEMENT DataSet (Extension*, Version, DataSupplier?, Command*, Media+, Command*)>

<!-- Supported datatypes (mandatory) -->
<!ELEMENT AlphaNumeric EMPTY>
<!ELEMENT Date (Format?)>
<!ELEMENT Numeric ((ImpliedAccuracy | Accuracy)?)>

<!-- Supported codepages:
     Be careful to explicitly define RecordDelimiter when using
	 a non-default codepage.

     ANSI is the default codepage when not specified -->
<!ELEMENT ANSI EMPTY>
<!ELEMENT Macintosh EMPTY>
<!ELEMENT OEM EMPTY>
<!ELEMENT UTF16 EMPTY>
<!ELEMENT UTF7 EMPTY>
<!ELEMENT UTF8 EMPTY>

<!-- Supported file formats:
     FixedLength
	 VariableLength -->
<!ELEMENT FixedLength ((Length | RecordDelimiter)?, ((FixedPrimaryKey+, FixedColumn*) | (FixedColumn+)), ForeignKey*)>
<!ELEMENT FixedColumn (Name, Description?, (Numeric | AlphaNumeric | Date), Map*, FixedRange)>
<!ELEMENT FixedPrimaryKey (Name, Description?, (Numeric | AlphaNumeric | Date), Map*, FixedRange)>
<!ELEMENT VariableLength (ColumnDelimiter?, RecordDelimiter?, TextEncapsulator?, ((VariablePrimaryKey+, VariableColumn*) | (VariableColumn+)), ForeignKey*)>
<!ELEMENT VariableColumn (Name, Description?, (Numeric | (AlphaNumeric, MaxLength?) | Date), Map*)>
<!ELEMENT VariablePrimaryKey (Name, Description?, (Numeric | (AlphaNumeric, MaxLength?) | Date), Map*)>

<!-- Description of the entity supplying the data. (Optional) -->
<!ELEMENT DataSupplier (Name, Location, Comment)>

<!-- The first Media will contain index.xml. Importing will process each media listed -->
<!ELEMENT Media (Name, Command*, Table*, Command*, AcceptNoTables?)>

<!-- Elements common to FixedLength & VariableLength are propagated to Table. -->
<!ELEMENT Table (URL, Name?, Description?, Validity?, (ANSI | Macintosh | OEM | UTF16 | UTF7 | UTF8)?, (DecimalSymbol, DigitGroupingSymbol)?, SkipNumBytes?, Range?, Epoch?, (VariableLength | FixedLength))>

<!-- ForeignKeys denote joins or relationships between tables.
     To successfully join two tables make sure both the PrimaryKey
	 and the referenced column (ForeignKey) are of the same datatype.
	 Results are undefined when joining two tables with different
	 key datatypes. Most likely an error will occur.

     see line 35 for information about Alias -->
<!ELEMENT ForeignKey (Name+, References, Alias*)>

<!-- Maps AlphaNumeric columns from 'From' to 'To'
     ie. From         To
	     ============ =============
		 True         1
		 True         -1
		 False        0

	 Basically, a map is an associative container.

	 The standard implementation only supports
	 AlphaNumeric datatypes. The following
	 conversions are NOT supported.

	 Numeric      -> AlphaNumeric
	 Date         -> AlphaNumeric
	 AplhaNumeric -> Date
	 AlphaNumeric -> Numeric
-->
<!ELEMENT Map (Description?, From, To)>

<!-- Documentation for table validity. -->
<!ELEMENT Validity (Range, Format?)>

<!-- End Complex Types -->
`;

/** Yeni sürüm (3.0) yayımlanınca yanına ayrı bir nesne eklenir; eski günler eski biçimle okunabilir kalır. */
export const DSFINVK_24: AuditFormat = { version: '2.4', tables: TABLES_24, dtd: { name: 'gdpdu-01-09-2004.dtd', text: DTD_2004 } };
