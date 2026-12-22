/**
 * Polski (Polish): the worked example of adding a language (#23).
 *
 * MACHINE-ASSISTED TRANSLATION, NEEDS NATIVE REVIEW. Written with machine
 * help from the English file, not yet read by a Polish accountant. Fixes
 * are welcome (CONTRIBUTING.md); keep every key and {placeholder}.
 *
 * Why Polish: four plural forms (one, few, many, other: 1 pakiet,
 * 2 pakiety, 5 pakietów, 1,5 pakietu), so the plural handling is proven,
 * and long words for the 390 px check. Numbers "12 345,67" (no grouping
 * below 10 000), dates "28.11.2026". Debit and credit are Wn and Ma.
 */
import { language } from './types';

export default language({
  code: 'pl',
  name: 'Polski',
  locale: 'pl-PL',
  review: 'machine-assisted, needs native review',
  numbers: { group: ' ', decimal: ',', minimumGroupingDigits: 2 },
  dates: 'locale',
  messages: {
    'field.legalRegistrationNumber': 'UEN lub numer rejestrowy',
    'field.receivedByPeppol': 'Otrzymano przez Peppol',
    'field.supplierDocumentUuid': 'UUID dokumentu dostawcy',
    'field.supplierReference': 'Numer faktury dostawcy',
    'field.documentUuid': 'UUID dokumentu',
    'invoiceNow.identityIndividual': 'Osoba fizyczna (NA w pliku)',
    'invoiceNow.identityMissing': 'Nie zapisano',
    'invoiceNow.yes': 'Tak',
    'invoiceNow.no': 'Nie',
    'field.partyGstRegistrationNumber': "Nr rejestracji GST klienta",
    'own.refused.srcaSNoCustomerGst':
      "Ta sprzedaż ma pozycję z kodem SRCA-S (rozliczenie przez klienta), a klient nie ma numeru rejestracji GST. Faktura podatkowa w tym trybie musi go zawierać. Zapisz numer rejestracji GST klienta albo użyj innego kodu GST, jeśli ta sprzedaż nie jest rozliczana przez klienta. Nic nie zostało zmienione.",
    'own.refused.invoiceNowPrepared':
      'Plik InvoiceNow został przygotowany. Nie można anulować tej faktury. Poproś agenta o przygotowanie korekty.',
    'settings.log.action.confirm_invoicenow_legacy_identity':
      'Potwierdzono dane rejestracyjne na starszych fakturach',

    'app.title': 'Pacioli',
    'app.subtitle': 'Zatwierdzenia',
    'app.signOut': 'Wyloguj',
    'app.newBuild':
      'Dostępna jest nowa wersja Pacioli. Odśwież, aby z niej korzystać (to, co wpisano na tej stronie i nie wysłano, przepadnie).',
    'app.reload': 'Odśwież',
    'app.language': 'Język',
    'app.theme': 'Motyw',
    'app.theme.system': 'Jak na tym urządzeniu',
    'app.theme.light': 'Jasny',
    'app.theme.dark': 'Ciemny',
    'summary.agentReasonMore':
      'Otwórz dokument, aby przeczytać całe uzasadnienie agenta.',
    'app.loading': 'Wczytywanie…',
    'app.retry': 'Spróbuj ponownie',
    'app.back': 'Wszystkie zatwierdzenia',
    'app.error': 'Coś poszło nie tak: {message}',
    'app.unreachable':
      'Nie można połączyć się z serwerem Pacioli. Czy jest uruchomiony?',
    'app.signedInAs': 'Zalogowano jako {name}',

    'signin.title': 'Zaloguj się',
    'signin.intro':
      'Agent przygotowuje księgowania; nic nie zostanie zaksięgowane, dopóki tego nie zatwierdzisz. Aby zatwierdzić lub odrzucić, zaloguj się kluczem zatwierdzającego. Agent nigdy nie ma tego klucza.',
    'signin.where.file':
      'Klucz zatwierdzającego jest w tym pliku, na komputerze, na którym działa Pacioli:',
    'signin.where.copy':
      'Aby skopiować go do schowka bez wyświetlania, uruchom to polecenie w terminalu na tym komputerze, a potem wklej tutaj:',
    'signin.where.copyButton': 'Kopiuj polecenie',
    'signin.where.copied':
      'Polecenie skopiowane. Uruchom je w terminalu, a potem wklej tutaj klucz.',
    'signin.where.copyFailed':
      'Nie udało się skopiować. Zaznacz polecenie i skopiuj je.',
    'signin.where.env':
      'Ten serwer bierze klucz zatwierdzającego z ustawienia PACIOLI_APPROVER_TOKEN podanego przy uruchomieniu, nie z pliku. Zapytaj osobę, która go uruchomiła.',
    'signin.where.plugin':
      'Pacioli zainstalowano jako wtyczkę RealTimeX. Klucz zatwierdzającego pokazano raz, podczas konfiguracji. Jeśli go nie masz, ustaw nowy na stronie konfiguracji.',
    'signin.where.setupLink': 'Otwórz stronę konfiguracji',
    'signin.where.unknown':
      'Klucz jest w pliku approver.token w katalogu danych Pacioli, na komputerze, na którym działa Pacioli.',
    'signin.os.macos': 'macOS',
    'signin.os.linux': 'Linux',
    'signin.os.windows': 'Windows (PowerShell)',
    'signin.token': 'Wklej swój klucz logowania',
    'signin.name': 'Twoje imię i nazwisko',
    'signin.nameHelp': 'Zapisywane przy każdej Twojej decyzji.',
    'signin.where.line':
      'Klucz zatwierdzającego właściciela jest przechowywany na komputerze, na którym działa Pacioli.',
    'signin.where.title': 'Gdzie go znaleźć?',
    'signin.cashierLabel':
      'Kasjer? Wklej klucz logowania otrzymany od właściciela; imię nie jest potrzebne.',
    'signin.as': 'Logowanie jako {name}',
    'signin.notYou': 'To nie Ty?',
    'signin.submit': 'Zaloguj',
    'signin.checking': 'Sprawdzanie…',
    'signin.session':
      'Klucz jest przechowywany tylko w tej karcie przeglądarki, do wylogowania lub zamknięcia karty.',
    'signin.needToken': 'Wklej klucz zatwierdzającego lub login kasjera.',
    'signin.needName': 'Wpisz swoje imię i nazwisko.',
    'signin.wrongToken': 'Ten klucz został odrzucony.',
    'signin.agentToken':
      'To jest klucz agenta. Nie może niczego zatwierdzić. Użyj klucza zatwierdzającego.',
    'signin.disabled': 'Serwer nie może przyjmować decyzji: {message}',
    'signin.expired': 'Twój klucz został odrzucony; zaloguj się ponownie.',

    'list.title': 'Zatwierdzenia',
    'list.filter': 'Status',
    'list.empty': 'Nic tu nie ma.',
    'list.emptyPending': 'Nic nie czeka na Twoje zatwierdzenie.',
    'list.col.status': 'Status',
    'list.refresh': 'Odśwież',

    'filter.approved': 'Zatwierdzone',
    'filter.rejected': 'Odrzucone',
    'filter.superseded': 'Zastąpione',

    'action.submit': 'Zaksięguj',
    'action.cancel': 'ANULOWANIE',

    'status.pending': 'Oczekuje',
    'status.approved': 'Zatwierdzone',
    'status.rejected': 'Odrzucone',
    'status.superseded': 'Zastąpione',
    'status.posted': 'Zaksięgowane',
    'status.madeOfficial': 'Oficjalny',
    'status.partly-posted': 'Częściowo zaksięgowane',
    'status.stale': 'Zmienione od wniosku',
    'status.outOfDate': 'Nieaktualne',
    // r27: lapsed (lead's discard rule, master c7f83aff).
    // r39: unused approvals; an invoice's due date.
    'status.askedAgain': 'Poproszono ponownie',
    'status.unused': 'Nieużyta',
    'filter.unused': 'Nieużyte',
    'unused.posted':
      'Nieużyta: {document} zaksięgowano na podstawie innego zatwierdzenia.',
    'unused.postedBy':
      'Nieużyta: {document} zaksięgowano na podstawie zatwierdzenia {by}.',
    'unused.postedThenCancelled':
      'Nieużyta: {document} zaksięgowano na podstawie innego zatwierdzenia, a następnie anulowano.',
    'unused.postedByThenCancelled':
      'Nieużyta: {document} zaksięgowano na podstawie zatwierdzenia {by}, a następnie anulowano.',
    'unused.cancelled':
      'Nieużyta: {document} anulowano na podstawie innego zatwierdzenia.',
    'unused.cancelledBy':
      'Nieużyta: {document} anulowano na podstawie zatwierdzenia {by}.',
    'unused.discarded': 'Nieużyta: {document} odrzucono.',
    'unused.open': 'Otwórz {id}',
    'unused.nothing': 'To zatwierdzenie niczego już nie upoważnia.',
    'field.dueDate': 'Termin płatności',
    'status.lapsed': 'Wygasłe',
    'lapsed.title':
      'To zatwierdzenie nie może już zaksięgować: jego szkic usunięto po odmowie zaksięgowania.',
    'lapsed.batchKeyReplacedTitle':
      'Ten pakiet nie może już zaksięgować: jeden z jego szkiców usunięto po tym, jak zastąpiono klucz, którym go zatwierdzono.',
    'lapsed.batchTitle':
      'Ten pakiet nie może już zaksięgować: jeden z jego szkiców usunięto po odmowie zaksięgowania.',
    'lapsed.what': '{document}: usunięty {at} przez {by}.',
    'lapsed.whatAt': '{document}: usunięty {at}.',
    'lapsed.batchWhole':
      'Pakiet wygasa w całości: pozostałe szkice zaksięgują się tylko w nowym pakiecie lub z nowym zatwierdzeniem.',
    'lapsed.next':
      'Decyzja i jej podpis pozostają bez zmian. Aby zaksięgować, potrzebne jest nowe zatwierdzenie.',
    'lapsed.refusals': 'Odmowy zaksięgowania:',
    'lapsed.refusedOther': '{at}, {document}: serwer odmówił.',
    'lapsed.short':
      'Szkic usunięty po odmowie zaksięgowania: nie zaksięguje się',
    // r28: refusal codes in words; accounts on groups; received, not invoiced.
    'refusal.BUSINESS_RULE_VIOLATION':
      'reguła ksiąg odrzuciła go przy księgowaniu',
    'refusal.VALIDATION_ERROR':
      'jego treść odrzucono przy księgowaniu jako niepełną lub błędną',
    'refusal.PERIOD_LOCKED':
      'jego data przypada w zamkniętym okresie, więc nie można go było zaksięgować',
    'refusal.POSTING_REFUSED': 'bramka księgowania odmówiła jego zaksięgowania',
    'refusal.APPROVAL_STALE':
      'reguła ceny lub rabatu zmieniła się po zatwierdzeniu, więc przy księgowaniu ceny już się nie zgadzały',
    'refusal.ACCOUNT_DISABLED':
      'księguje na konto wyłączone po zatwierdzeniu, więc nie można go było zaksięgować',
    'lapsed.refusedKnown': '{at}, {document}: {reason}.',
    'lapsed.serverWords': 'Słowa serwera',
    'nav.groupRefs': 'Konta zbiorcze',
    'nav.rnb': 'Przyjęte, niezafakturowane',
    'groupRefs.title': 'Odwołania do kont zbiorczych',
    'groupRefs.intro':
      'Konto zbiorcze grupuje konta, a nie zapisy: księgowanie na nie jest odrzucane. Te ustawienia i kartoteki wskazują konto zbiorcze, więc każde musi wskazywać jedno z jego kont.',
    'groupRefs.none':
      'Żadne ustawienie ani kartoteka nie wskazuje konta zbiorczego.',
    'groupRefs.some.one':
      '{count} ustawienie lub kartoteka wskazuje konto zbiorcze. Wskaż w nim jedno z kont grupy, zanim trafi do księgowania.',
    'groupRefs.some.few':
      '{count} ustawienia lub kartoteki wskazują konto zbiorcze. Wskaż w każdym jedno z kont grupy, zanim trafią do księgowania.',
    'groupRefs.some.many':
      '{count} ustawień lub kartotek wskazuje konto zbiorcze. Wskaż w każdym jedno z kont grupy, zanim trafią do księgowania.',
    'groupRefs.some.other':
      '{count} ustawienia lub kartoteki wskazują konto zbiorcze. Wskaż w każdym jedno z kont grupy, zanim trafią do księgowania.',
    'groupRefs.col.where': 'Gdzie',
    'groupRefs.col.field': 'Pole',
    'groupRefs.col.group': 'Konto zbiorcze',
    'groupRefs.col.fix': 'Jak poprawić',
    'groupRefs.col.document': 'Dokument',
    'groupRefs.fix.tool': 'Agent może to poprawić narzędziem',
    'groupRefs.fix.tax':
      'Agent może zmienić wiersz narzędziem update_tax_template; szablon użyty w zaksięgowanych dokumentach jest zamrożony, więc tworzy nowy narzędziem create_tax_template.',
    'groupRefs.fix.none':
      'Żadne narzędzie agenta jeszcze tego nie zmienia: zmień to sam w ustawieniach firmy lub w kartotece.',
    'groupRefs.entriesTitle': 'Zapisy już na kontach zbiorczych',
    'groupRefs.entriesNone':
      'Żaden zapis nie jest na koncie, które jest teraz zbiorcze.',
    'groupRefs.entriesCount.one':
      '{count} zapis jest na koncie, które jest teraz zbiorcze.',
    'groupRefs.entriesCount.few':
      '{count} zapisy są na kontach, które są teraz zbiorcze.',
    'groupRefs.entriesCount.many':
      '{count} zapisów jest na kontach, które są teraz zbiorcze.',
    'groupRefs.entriesCount.other':
      '{count} zapisu jest na kontach, które są teraz zbiorcze.',
    'groupRefs.entriesHelp':
      'Nic ich nie zmienia: zaksięgowano je, zanim konto stało się zbiorcze. Anulowanie dokumentu wciąż może je cofnąć.',
    'groupRefs.schema.AccountingSettings': 'Ustawienia księgowe',
    'groupRefs.schema.InventorySettings': 'Ustawienia magazynu',
    'groupRefs.schema.POSSettings': 'Ustawienia sprzedaży w punkcie',
    'groupRefs.schema.Defaults': 'Ustawienia domyślne',
    'groupRefs.schema.Item': 'Pozycja',
    'groupRefs.schema.PaymentMethod': 'Metoda płatności',
    'groupRefs.schema.Party': 'Kontrahent',
    'groupRefs.schema.Tax': 'Szablon podatku',
    'groupRefs.schema.LoyaltyProgram': 'Program lojalnościowy',
    'groupRefs.schema.FixedAsset': 'Środek trwały',
    'groupRefs.schema.AllocationSchedule': 'Harmonogram',
    'rnb.title': 'Towary przyjęte, jeszcze niezafakturowane',
    'rnb.intro':
      'Według przyjęć, na dany dzień: co przyjęto, co zafakturowano i co pozostaje otwarte, wobec salda konta towarów przyjętych, niezafakturowanych.',
    'rnb.ties':
      'Na {date} otwarte przyjęcia i zapisy bez przyjęcia sumują się do salda {account}.',
    'rnb.noTie':
      'Na {date} nie sumują się do salda {account}: różnica {difference}.',
    'rnb.noTieHelp': 'Zobacz poniżej zapisy bez przyjęcia i różnice cen.',
    'rnb.disagree':
      'Serwer i własne sumy tej strony nie zgadzają się co do uzgodnienia. Nie polegaj na tej stronie, dopóki nie zostanie sprawdzona.',
    'rnb.openTotal': 'Otwarte na przyjęciach',
    'rnb.unattributedTotal': 'Bez przyjęcia',
    'rnb.explained': 'Razem',
    'rnb.balance': 'Saldo {account}',
    'rnb.difference': 'Różnica (razem − saldo)',
    'rnb.receipts': 'Przyjęcia',
    'rnb.receiptsNone': 'Na {date} żadne przyjęcie nie jest otwarte.',
    'rnb.col.receipt': 'Przyjęcie',
    'rnb.col.party': 'Dostawca',
    'rnb.col.invoices': 'Faktury',
    'rnb.col.received': 'Przyjęto',
    'rnb.col.billed': 'Zafakturowano',
    'rnb.col.open': 'Otwarte',
    'rnb.col.document': 'Dokument',
    'rnb.col.amount': 'Kwota',
    'rnb.noInvoice': 'Jeszcze brak',
    'rnb.priceDifferences': 'Zafakturowano po innej cenie:',
    'rnb.priceDifference':
      '{item}, {invoice}: {quantity} po {invoiceRate}, przyjęto po {receiptRate}; różnica {difference}',
    'rnb.discountsNotCleared':
      "Rabat nadal tutaj, z faktur zaksięgowanych, zanim Pacioli zaczął odejmować go od kosztu towaru (wersja wstępna: VN-Q12 jest otwarte):",
    'rnb.discountNotCleared':
      "{invoice}: {discount}. Poproś agenta o przygotowanie korekty; zostanie zaksięgowana po zatwierdzeniu.",
    'rnb.discountNotClearedDraft':
      "{invoice}: {discount}. Jej korekta {draft} jest wersją roboczą i czeka na zatwierdzenie.",
    'rnb.discountNotClearedStale':
      "{invoice}: {discount}. Jej korekty {draft} nie można zaksięgować: towar zmienił się od jej przygotowania. Poproś agenta o odrzucenie wersji roboczej i przygotowanie jej ponownie.",
    'rnb.unattributed': 'Bez przyjęcia',
    'rnb.unattributedNone': 'Każdy zapis na koncie wynika z przyjęcia.',
    'rnb.receiptCount.one': '{count} przyjęcie',
    'rnb.receiptCount.few': '{count} przyjęcia',
    'rnb.receiptCount.many': '{count} przyjęć',
    'rnb.receiptCount.other': '{count} przyjęcia',
    'rnb.unattributedHelp':
      'Zapisy na koncie, których nie wyjaśnia żadne przyjęcie: faktura bez przyjęcia albo polecenie księgowania.',
    'rnb.toStockTie': 'Magazyn a księga',
    // r30 (#45): a party's statement; what is overdue.
    'nav.overdue': 'Zaległości',
    'nav.collections': 'Windykacja',
    // #91: donors and acknowledgment letters.
    'nav.donors': 'Darczyńcy',
    'donors.title': 'Darczyńcy',
    'donors.intro':
      'Darowizny według darczyńcy za rok kalendarzowy, wartość towarów lub usług przekazanych w zamian oraz potwierdzenia, których potrzebują darczyńcy w USA (IRS Publication 1771). Nic tutaj nie księguje ani nie zmienia dokumentów.',
    'donors.preview':
      'Wersja wstępna: do przejrzenia przez amerykańskiego doradcę podatkowego',
    'donors.year': 'Rok',
    'donors.check.title': 'Sprawdzenie listów',
    'donors.check.help':
      'Darowizna 250 lub więcej wymaga potwierdzenia, a darowizna powyżej 75, za którą darczyńca coś otrzymał, także ujawnienia.',
    'donors.check.ok': 'Nic do wysłania za {year}.',
    'donors.check.needsAck': 'wymaga potwierdzenia',
    'donors.check.needsDisclosure':
      'wymaga ujawnienia {value} przekazanych w zamian',
    'donors.none':
      'Brak darowizn w {year}. Poproś agenta, aby oznaczył konta przychodów z darowizn jako konta darowizn.',
    'donors.status.due': 'Do wysłania',
    // issue 220: review the exact gift settlement before making a letter.
    'donors.status.held': 'List wstrzymany',
    'donors.status.manual': 'Wcześniejszy list wymaga ręcznej korekty',
    'donors.check.manualTitle': 'Listy wymagające ręcznej korekty',
    'donors.check.manual': 'Wcześniejszy list {letter} podawał {prior}; ta darowizna wynosi teraz {current}, bo rozliczenie umorzono. Popraw lub wycofaj list u darczyńcy poza Pacioli; poproś doradcę organizacji non-profit w USA o sprawdzenie treści.',
    'donors.settlement.manualCorrection': 'Darowiznę {gift} umorzono w całości. Wcześniejszy list {letter} uwzględniał {prior}; obecna kwota to 0,00. Popraw lub wycofaj list u darczyńcy poza Pacioli, po sprawdzeniu treści przez doradcę organizacji non-profit w USA.',
    'donors.settlement.otherGifts': 'Nowy list może objąć inne otrzymane darowizny, lecz pominięcie tej umorzonej darowizny nie koryguje wcześniejszego listu.',
    'donors.settlement.heldTitle': 'Listy wstrzymane',
    'donors.settlement.heldCheck': 'Sprawdź każde rozliczenie przed utworzeniem listu dla danego darczyńcy.',
    'donors.settlement.review': 'Sprawdź rozliczenie',
    'donors.settlement.heldLetter': 'List jest wstrzymany, dopóki rozliczenie darowizny pozostaje niewyjaśnione. Sprawdź je poniżej.',
    'donors.settlement.title': 'Przegląd rozliczeń',
    'donors.settlement.status.unknown': 'Niewyjaśnione — nieujęte w liście',
    'donors.settlement.status.processor_fee': 'Opłata operatora — uwzględniona pełna wpłata darczyńcy',
    'donors.settlement.status.forgiven': 'Umorzono — wyłączone z listu',
    'donors.settlement.gift': 'Darowizna',
    'donors.settlement.source': 'Rozliczenie',
    'donors.settlement.amount': 'Kwota dla tej darowizny',
    'donors.settlement.evidenceShown': 'Dowód: {evidence}',
    'donors.settlement.change': 'Zmień decyzję',
    'donors.settlement.ownerOnly': 'Właściciel musi sprawdzić to rozliczenie.',
    'donors.settlement.question': 'Co dowód mówi o kwocie {amount}?',
    'donors.settlement.choice.processor_fee': 'Opłata operatora — uwzględnij pełną wpłatę darczyńcy',
    'donors.settlement.choice.forgiven': 'Umorzono — nie uwzględniaj w liście',
    'donors.settlement.evidence': 'Notatka o dowodzie',
    'donors.settlement.evidenceHelp': 'Wskaż dokument lub wiadomość, na której opiera się decyzja.',
    'donors.settlement.markUnknown': 'Oznacz ponownie jako niewyjaśnione',
    'donors.settlement.choose': 'Wybierz rodzaj rozliczenia.',
    'donors.settlement.needsEvidence': 'Wpisz notatkę o dowodzie, co najmniej 3 znaki.',
    'donors.settlement.reason': 'Rodzaj rozliczenia ustawiony na stronie Darczyńcy',
    'donors.settlement.saved': 'Zapisano przegląd rozliczenia. Wcześniejsze listy się nie zmieniły; utwórz nowy, jeśli wymaga korekty.',
    'donors.settlement.unresolvedTotal': 'Niewyjaśnione, nieujęte: {amount}',
    'donors.settlement.forgivenTotal': 'Umorzone, wyłączone: {amount}',
    'donors.settlement.unresolvedLine': 'Niewyjaśnione, nieujęte: {amount}',
    'donors.settlement.forgivenLine': 'Umorzone, wyłączone: {amount}',
    'donors.status.sent': 'List utworzono {date}',
    'donors.letter': 'List (PDF)',
    'donors.letterHelp':
      'Utworzenie listu zapisuje go za ten rok, a sprawdzenie przestaje go wskazywać. List jest po angielsku.',
    'donors.letterReason': 'List do darczyńcy za {year}, ze strony Darczyńcy',
    'donors.letterDone': 'List do {party} zapisany i odnotowany ({name}).',
    'donors.col.document': 'Dokument',
    'donors.col.date': 'Data',
    'donors.col.amount': 'Otrzymano',
    'donors.col.value': 'W zamian',
    'donors.col.deductible': 'Do odliczenia',
    'donors.col.letter': 'List',
    'donors.acknowledged.yes': 'Utworzono',
    'donors.acknowledged.no': 'Nie utworzono',
    'donors.value.edit': 'Wartość w zamian',
    'donors.value.label': 'Wartość',
    'donors.value.description': 'Co przekazano',
    'donors.value.placeholder': 'np. 2 bilety na festiwal',
    'donors.value.save': 'Zapisz',
    'donors.value.cancel': 'Anuluj',
    'donors.value.invalid':
      'Podaj kwotę 0 lub większą, najwyżej 2 miejsca po przecinku.',
    'donors.value.reason': 'Wartość w zamian, ustawiona na stronie Darczyńcy',
    'donors.value.done': 'Zapisano wartość w zamian dla {document}.',
    'donors.inLetter': 'W liście',
    'donors.netReceived': 'Otrzymano netto w {year}: {amount}',
    'donors.adjustments': 'Korekty',
    'donors.adjustmentsHelp':
      'Zwroty i darowizny zwrócone w całości są odejmowane od kwoty otrzymanej netto. Faktura korygująca z roku darowizny pomniejsza tę darowiznę, także w liście; korekta z późniejszego roku nie, i jest wymieniona tutaj.',
    'donors.notInLetter': 'Nie ma tego w liście: sprawdź z doradcą podatkowym.',
    // Issue 219.
    'donors.receivedOnly':
      'Listy i ten wykaz liczą pieniądze otrzymane w danym roku. Przy metodzie memoriałowej Form 990 oraz Schedule A i B liczą darowizny inaczej, więc nie przepisuj tam tych sum.',
    'donors.writtenOff':
      '{document}: {amount} z kwoty liczonej jako otrzymana zostało odpisane, a nie zapłacone. To prawidłowe, jeśli była to opłata operatora kart. Jeśli kwota została darowana, list podaje za dużo: zapytaj doradcę podatkowego, zanim go wyślesz.',
    'donors.check.toCorrect':
      'list podaje {amount} otrzymane i już się nie zgadza: utwórz nowy',
    'donors.status.correct': 'List do korekty',
    'donors.changedHow':
      'Wcześniej utworzony list nie zgadza się już z tym, co jest tutaj. Zostaje taki, jaki został wysłany. Aby go skorygować, utwórz tutaj nowy list i wyślij go darczyńcy z informacją, że zastępuje poprzedni.',
    'donors.pledgedHelp':
      'Zafakturowano, ale nie zapłacono do końca roku. List obejmuje tylko otrzymane kwoty.',
    'donors.pledged': 'Zadeklarowano, jeszcze nie otrzymano',
    'donors.value.needsDescription':
      'Podaj, co przekazano: list opisuje to razem z wartością.',
    'donors.lessReturn': 'minus {document} ({amount})',
    'donors.returnedInFull': 'zwrócono w całości:',
    'donors.inKind.title': 'Darowizny rzeczowe',
    'donors.inKind.help':
      'Listy dla darowizn rzeczowych pojawią się później. Opisują dar bez podawania wartości.',
    'donors.inKind.notChecked':
      'Darowizny rzeczowe nie są jeszcze w tym sprawdzeniu.',
    // Task 91b: Product/UX's follow-up round.
    'donors.notUs':
      'Darczyńcy i ich listy są dla firmy w Stanach Zjednoczonych.',
    'donors.check.needsAckAndDisclosure':
      'wymaga potwierdzenia z ujawnieniem {value} przekazanych w zamian',
    'donors.acknowledged.changed': 'Utworzono na {amount}, potem zmieniono',
    'donors.value.editFor': 'Wartość w zamian, {document}',
    'donors.value.overGift': 'Więcej niż darowizna',
    'donors.missing.address':
      'W listach brakuje adresu firmy. Poproś agenta o jego ustawienie.',
    'donors.missing.ein':
      'W listach brakuje numeru EIN firmy. Poproś agenta o jego ustawienie.',
    'donors.missing.both':
      'W listach brakuje adresu i numeru EIN firmy. Poproś agenta o ich ustawienie.',
    'donors.laterCreditNote':
      ', faktura korygująca do {gift} (darowizna z {year}). List za {year} się nie zmienia: sprawdź z doradcą podatkowym.',
    'donors.status.madeNothingNow':
      'List utworzono {date} na {amount}; obecnie nic nie otrzymano',
    'donors.unattributed.one':
      '{count} wpis na kontach darowizn nie wskazuje darczyńcy ({total}):',
    'donors.unattributed.few':
      '{count} wpisy na kontach darowizn nie wskazują darczyńcy ({total}):',
    'donors.unattributed.many':
      '{count} wpisów na kontach darowizn nie wskazuje darczyńcy ({total}):',
    'donors.unattributed.other':
      '{count} wpisu na kontach darowizn nie wskazuje darczyńcy ({total}):',
    'donors.unattributedHow':
      'Poproś agenta, aby wystornował wpis i wprowadził go ponownie z darczyńcą w wierszu.',
    'contacts.statement': 'Wyciąg rozrachunków',
    // r36: what a single approval signed it posts.
    'signedPosting.title': 'Co trafia do księgi',
    'signedPosting.help':
      'Podpisane z decyzją: wiersze księgi, które zatwierdza zatwierdzający. Szkic zaksięguje dokładnie je albo nic.',
    'signedPosting.col.account': 'Konto',
    'signedPosting.col.party': 'Kontrahent',
    'signedPosting.col.debit': 'Wn',
    'signedPosting.col.credit': 'Ma',
    'signedPosting.col.total': 'Razem',
    'signedPosting.same': 'Szkic nadal księguje dokładnie to.',
    'signedPosting.sameContent':
      'Szkic nie zmienił się od wniosku: to nadal jego pozycje.',
    'signedPosting.partyNote':
      'Podpisane wiersze podają kontrahenta dokumentu przy każdym koncie.',
    'signedPosting.differsTitle': 'Szkic księguje teraz inaczej.',
    'signedPosting.differs':
      '{account}: zatwierdzono {approved}, teraz {now}. To zatwierdzenie jest nieaktualne: poproś agenta o ponowny wniosek.',
    'signedPosting.movedTitle': 'Pacioli księguje teraz tylko pieniądze, które rzeczywiście przepłynęły.',
    'signedPosting.movedIn': 'W chwili wniosku ta płatność miała zaksięgować {whole} na {account} i {back} z powrotem. Teraz księguje wpływ {now}, jeden raz. Saldo, rozliczone zadłużenie i odpis są takie same. To zatwierdzenie jest nieaktualne: poproś agenta o ponowny wniosek.',
    'signedPosting.movedOut': 'W chwili wniosku ta płatność miała zaksięgować {whole} z {account} i {back} z powrotem. Teraz księguje wypływ {now}, jeden raz. Saldo, rozliczone zadłużenie i odpis są takie same. To zatwierdzenie jest nieaktualne: poproś agenta o ponowny wniosek.',
    'signedPosting.movedNone': 'W chwili wniosku ta płatność miała zaksięgować {whole} jako wpływ i wypływ na {account}. Żadne pieniądze nie przepłynęły, więc teraz nic tam nie księguje. Saldo, rozliczone zadłużenie i odpis są takie same. To zatwierdzenie jest nieaktualne: poproś agenta o ponowny wniosek.',
    'signedPosting.vatInCostTitle':
      'Pacioli ujmuje teraz VAT, którego nie można odliczyć, w koszcie.',
    'signedPosting.vatInCost':
      'W chwili wniosku ta faktura miała zaksięgować {amount} na {account}. Ten VAT wchodzi teraz w koszt zakupu. Dług wobec dostawcy jest taki sam. To zatwierdzenie jest nieaktualne: poproś agenta o ponowny wniosek.',
    'books.oldWriteOffs': 'Wpływy i wypływy zawierają po {amount}, które nie przepłynęły: różnice zamknięte przy płatnościach. Saldo jest prawidłowe.',
    'books.correctedTax.paid': 'Poprawiono: przed aktualizacją Pacioli dla tej firmy w dniu {date} ta księga pokazywała VAT za okres i VAT zapłacony wyższe o {amount}. Kwota końcowa jest taka sama.',
    'books.correctedTax.payable': 'Poprawiono: przed aktualizacją Pacioli dla tej firmy w dniu {date} ta księga pokazywała VAT do zapłaty wyższy o {amount}.',
    'books.correctedTax.refunded': 'Poprawiono: przed aktualizacją Pacioli dla tej firmy w dniu {date} ta księga pokazywała VAT naliczony i VAT zwrócony wyższe o {amount}. Kwota końcowa jest taka sama.',
    'books.correctedTax.keep': 'Zachowaj podpisany egzemplarz. Jeśli sprawozdanie za ten rok już złożono, poproś księgowego o korektę z objaśnieniem w księgach roku, w którym wykryto błąd.',
    'books.writeOffCosts.notPaid': 'Koszty zawierają {amount}, których klienci nie zapłacili. Sprzedaż liczy się do przychodu w całości, choć ta część nie wpłynęła. To, czy można ją odliczyć, zależy od powodu: zapytaj księgowego.',
    'books.writeOffCosts.letOff': '{amount} darowane przez dostawców lub klientów obniża tu koszty. Może to być przychód: zapytaj księgowego.',
    'books.writeOffCosts.letOffIncome': '{amount} darowane przez dostawców lub klientów obniża tu koszty. Może to być pozostały przychód: zapytaj księgowego.',
    'books.writeOffCosts.notPaidBack': 'Koszty zawierają {amount}, których dostawcy nie zwrócili. To, czy można je odliczyć, zależy od powodu: zapytaj księgowego.',
    'signedPosting.roundedApart': 'Kwoty są tu zaokrąglone, więc sumy różnią się o {difference}. Księgi przechowują dokładne kwoty, które się bilansują.',
    'forms.oldWriteOffs': 'Konto {account}: obroty Wn i Ma zawierają po {amount}, które nie przepłynęły: różnice zamknięte przy płatnościach. Saldo jest prawidłowe.',
    'signedPosting.pricingTitle':
      'Księgowanie odrzuciłoby ten szkic w obecnej postaci.',
    'signedPosting.pricing':
      'Wiersze są takie same, ale cennik lub wykorzystanie punktów lojalnościowych zmieniły się od prośby: {why}. To zatwierdzenie jest nieaktualne: poproś agenta o aktualizację szkicu i ponowną prośbę o zatwierdzenie.',
    'signedPosting.closingTitle': 'To zamknięcie jest nieaktualne.',
    'signedPosting.closingWayOut': 'Odrzuć je, a agent przygotuje zamknięcie od nowa.',
    'signedPosting.closingApprovedTitle': 'To zamknięcie nie zostanie zaksięgowane.',
    'signedPosting.closingApprovedWayOut': 'Agent usunie ten szkic i przygotuje zamknięcie od nowa do Twojego zatwierdzenia.',
    'signedPosting.householdYearStartTitle': 'Ten zapis jest zbędny: gospodarstwo prowadzące działalność nie przenosi wyniku z 4212 na 4211 na początku roku.',
    'signedPosting.householdYearStartWayOut': 'Odrzuć go, a agent go usunie. Nic go nie zastąpi.',
    'signedPosting.householdYearStartWayOutApproved': 'Nie zostanie zaksięgowany. Agent go usunie i nic go nie zastąpi.',
    'signedPosting.closingWayOutVn': 'Odrzuć je, a agent usunie ten szkic i pozostałe szkice zamknięcia roku, także ten z pierwszego dnia następnego roku, i przygotuje zamknięcie od nowa.',
    'signedPosting.closingApprovedWayOutVn': 'Agent usunie ten szkic i pozostałe szkice zamknięcia roku, także ten z pierwszego dnia następnego roku, i przygotuje zamknięcie od nowa do Twojego zatwierdzenia.',
    'vnClose.opening': 'Od przygotowania {entryOf} zaksięgowano lub anulowano zapisy w roku {from} – {to}, a',
    'vnClose.notMoved': 'konto {account} ma teraz za rok {now}, czego {entry} nie przenosi.',
    'vnClose.moved': 'konto {account} ma teraz za rok {now}, ale {entry} przenosi z niego {moved}.',
    'vnClose.several.one': 'dane za rok na {count} koncie różnią się od tego, co przenosi {entry}:',
    'vnClose.several.few': 'dane za rok na {count} kontach różnią się od tego, co przenosi {entry}:',
    'vnClose.several.many': 'dane za rok na {count} kontach różnią się od tego, co przenosi {entry}:',
    'vnClose.several.other': 'dane za rok na {count} kontach różnią się od tego, co przenosi {entry}:',
    'vnClose.line': '{account}: teraz {now}, zapis przenosi {moved}',
    'vnClose.more.one': 'i jeszcze {count} konto.',
    'vnClose.more.few': 'i jeszcze {count} konta.',
    'vnClose.more.many': 'i jeszcze {count} kont.',
    'vnClose.more.other': 'i jeszcze {count} konta.',
    'vnClose.result': 'wynik roku to teraz {now}, ale {entry} przenosi {moved} z konta {from} na konto {to}.',
    'vnClose.profit': 'zysk {amount}',
    'vnClose.lossNow': 'strata {amount}',
    'vnClose.lossMoved': 'stratę {amount}',
    'vnClose.side.debit': '{amount} (po stronie Wn)',
    'vnClose.side.credit': '{amount} (po stronie Ma)',
    'vnClose.thisEntry': 'ten zapis',
    'vnClose.thisEntryOf': 'tego zapisu',
    'vnClose.namedEntry': 'zapis {name}',
    'vnClose.namedEntryOf': '{name}',
    'closeUnit.notAlone': 'Zamknięcia roku {name} nie można zatwierdzić osobno.',
    'closeUnit.otherEntry': 'Zapis {name} ({entry}), z tego samego zamknięcia, jest nieaktualny:',
    'closeUnit.entry.income': 'przeniesienie przychodów na 911',
    'closeUnit.entry.expense': 'przeniesienie kosztów na 911',
    'closeUnit.entry.both': 'przeniesienie przychodów i kosztów na 911',
    'closeUnit.entry.result': 'przeniesienie wyniku z 911 na 4212',
    'closeUnit.entry.yearStart': 'przeniesienie z 4212 na 4211 pierwszego dnia następnego roku',
    'closeUnit.wayOut': 'Odrzuć je oraz {others}, a agent usunie szkice zamknięcia roku, także ten z pierwszego dnia następnego roku, i przygotuje zamknięcie od nowa.',
    'closeUnit.yearStartWaits': 'Przenosi wynik z zapisu {name}, który jest nieaktualny:',
    'closeUnit.wayOutApproved': 'Odrzuć {others}, a agent usunie szkice zamknięcia roku, także ten z pierwszego dnia następnego roku, i przygotuje zamknięcie od nowa do Twojego zatwierdzenia.',
    'closeUnit.refused.one': 'Nic nie zostało zatwierdzone. Gdy {ids} zostanie odrzucone, agent usunie szkice zamknięcia roku, także ten z pierwszego dnia następnego roku, i przygotuje zamknięcie od nowa.',
    'closeUnit.refused.few': 'Nic nie zostało zatwierdzone. Gdy {ids} zostaną odrzucone, agent usunie szkice zamknięcia roku, także ten z pierwszego dnia następnego roku, i przygotuje zamknięcie od nowa.',
    'closeUnit.refused.many': 'Nic nie zostało zatwierdzone. Gdy {ids} zostaną odrzucone, agent usunie szkice zamknięcia roku, także ten z pierwszego dnia następnego roku, i przygotuje zamknięcie od nowa.',
    'closeUnit.refused.other': 'Nic nie zostało zatwierdzone. Gdy {ids} zostaną odrzucone, agent usunie szkice zamknięcia roku, także ten z pierwszego dnia następnego roku, i przygotuje zamknięcie od nowa.',
    'batch.itemState.missing': 'usunięty',
    'batch.itemState.cancelled': 'anulowany',
    'batch.itemState.submitted': 'już zaksięgowany',
    'batch.itemState.changed': 'zmieniony od prośby',
    'batch.itemState.postsDifferently': 'księguje się inaczej',
    'batch.itemState.moneyMoved': 'księguje teraz tylko rzeczywisty przepływ',
    'batch.itemState.vatInCost':
      'księguje teraz swój VAT w koszcie',
    'batch.itemState.pricingChanged': 'zmiana cennika',
    'batch.itemState.closeOutOfDate': 'zamknięcie nieaktualne',
    'batch.itemState.distributionOutOfDate': 'podział dochodu nieaktualny',
    'drift.rule.gone': 'reguła cenowa {rule} dla {item} już nie istnieje',
    'drift.rule.off': 'reguła cenowa {rule} dla {item} jest wyłączona',
    'drift.rule.couponOnly':
      'reguła cenowa {rule} dla {item} działa teraz tylko z kodem rabatowym',
    'drift.rule.changed':
      'reguła cenowa {rule} dla {item} zmieniła się od przygotowania szkicu',
    'drift.rule.notApplicable':
      'reguła cenowa {rule} nie dotyczy już {item} (daty, ilość lub kwota)',
    'drift.coupon.gone': 'kod rabatowy {code} już nie istnieje',
    'drift.coupon.off': 'kod rabatowy {code} jest wyłączony',
    'drift.coupon.usedUp': 'kod rabatowy {code} został wykorzystany',
    'drift.coupon.notApplicable':
      'kod rabatowy {code} już nie obowiązuje (daty lub kwoty)',
    'drift.loyaltyPoints':
      'klient ma teraz {balance} punktów lojalnościowych do wykorzystania na dzień {date}, a nie {points}, które wykorzystuje ten szkic',
    'drift.loyaltyProgram.gone':
      'program lojalnościowy {program} już nie istnieje',
    'drift.loyaltyProgram.off':
      'program lojalnościowy {program} jest wyłączony',
    'drift.loyaltyProgram.usedUp':
      'program lojalnościowy {program} został wykorzystany',
    'drift.loyaltyProgram.usedUpOf':
      'program lojalnościowy {program} został wykorzystany ({used} z {limit} użyć)',
    'signedPosting.pricingSwitchOn':
      'Wiersze są takie same, ale cennik lub wykorzystanie punktów lojalnościowych zmieniły się od prośby: {why}. To zatwierdzenie jest nieaktualne: poproś agenta o aktualizację szkicu i ponowną prośbę o zatwierdzenie albo włącz ponownie {names}.',
    'signedPosting.nothing': 'nic',
    'signedPosting.accountParty': '{account} ({party})',
    'signedPosting.notRecorded':
      'Nie zapisano: zatwierdzenia sprzed 12.2026 podpisywały dokument, a nie jego księgowanie.',
    'statement.title': 'Wyciąg rozrachunków',
    'statement.pdf.view': 'Pokaż PDF',
    'statement.pdf.hide': 'Ukryj PDF',
    'statement.pdf.print': 'Drukuj',
    'statement.pdf.save': 'Zapisz PDF',
    'statement.pdf.failed': 'Nie utworzono PDF wyciągu ({message}).',
    'statement.pdf.frameTitle': 'PDF wyciągu rozrachunków: {party}',
    'statement.titleOf': 'Wyciąg rozrachunków: {party}',
    'statement.intro':
      'Ile klient lub dostawca jest winien albo ile jest mu się winnym, według księgi: saldo otwarcia, każdy dokument z saldem narastającym, saldo zamknięcia i wiekowanie.',
    'statement.party': 'Klient lub dostawca',
    'statement.show': 'Pokaż',
    'statement.ask': 'Podaj klienta lub dostawcę.',
    'statement.side.label': 'Strona',
    'statement.side.receivable': 'Jako klient (należności)',
    'statement.side.payable': 'Jako dostawca (zobowiązania)',
    'statement.sideLine.receivable': 'Należności, {from} – {to}',
    'statement.sideLine.payable': 'Zobowiązania, {from} – {to}',
    'statement.col.date': 'Data',
    'statement.col.document': 'Dokument',
    'statement.col.kind': 'Rodzaj',
    'statement.col.amount': 'Kwota',
    'statement.col.balance': 'Saldo',
    'statement.opening': 'Saldo otwarcia',
    'statement.closing': 'Saldo zamknięcia',
    'statement.none': 'Brak dokumentów w tym okresie.',
    'statement.emptyPeriod': 'Brak dokumentów z {party} od {from} do {to}',
    'statement.emptyPeriodHelp': 'Wybierz inny okres.',
    'statement.partyUnknown':
      'Nie ma klienta ani dostawcy o nazwie {party}: sprawdź nazwę.',
    'statement.against': 'do {document}',
    'statement.kind.Invoice': 'Faktura',
    'statement.kind.CreditNote': 'Faktura korygująca',
    'statement.kind.DebitNote': 'Nota obciążeniowa',
    'statement.kind.Receive': 'Wpłata',
    'statement.kind.Pay': 'Wypłata',
    'statement.kind.Payment': 'Płatność',
    'statement.kind.Journal': 'Polecenie księgowania',
    'statement.ageing': 'Wiekowanie na {date}',
    'statement.ageingHelp':
      'Otwarte dokumenty według dni po terminie, liczonych od terminu płatności każdej faktury (od jej daty, gdy terminu nie ma). „Nierozliczone” to kwoty niepokrywające żadnego dokumentu.',
    'statement.notDueYet': 'jeszcze przed terminem',
    'statement.dueOn': 'termin {date}',
    'statement.bucket.notDue': 'Przed terminem',
    'statement.bucket.1-30': '1–30 dni',
    'statement.bucket.31-60': '31–60 dni',
    'statement.bucket.61-90': '61–90 dni',
    'statement.bucket.over90': 'Ponad 90 dni',
    'statement.bucket.onAccount': 'Nierozliczone',
    'statement.bucket.total': 'Razem',
    'statement.daysOverdue.one': '{count} dzień po terminie',
    'statement.daysOverdue.few': '{count} dni po terminie',
    'statement.daysOverdue.many': '{count} dni po terminie',
    'statement.daysOverdue.other': '{count} dnia po terminie',
    'statement.problem.title':
      'Ten wyciąg się nie sumuje. Nie wysyłaj go, dopóki nie zostanie sprawdzony:',
    'statement.problem.difference':
      'Wiekowanie nie sumuje się do salda zamknięcia (serwer też to zgłasza).',
    'statement.problem.running':
      'Któreś saldo narastające nie jest sumą poprzedniego i swojego wiersza.',
    'statement.problem.closing':
      'Saldo otwarcia plus wiersze nie daje salda zamknięcia.',
    'statement.problem.ageing':
      'Przedziały wiekowania i kwoty nierozliczone nie sumują się do sumy i salda zamknięcia.',
    'overdue.title': 'Zaległości',
    'overdue.intro':
      'Otwarte faktury po terminie na dany dzień, według klienta lub dostawcy, z liczbą dni po terminie i kwotą do zapłaty. Wysyłanie przypomnień odbywa się poza Pacioli.',
    'overdue.side.label': 'Czyje',
    'overdue.side.receivable': 'Klienci',
    'overdue.side.payable': 'Dostawcy',
    'overdue.minDays': 'Co najmniej tyle dni po terminie',
    'overdue.minDaysRefused': 'Wpisz liczbę dni jako liczbę całkowitą od 1 do {max}.',
    // Task vf1 (issue 153): a view's refusal of a field, by its rule.
    'fieldRefused.required': 'Uzupełnij to pole.',
    'fieldRefused.minLength.one': 'Wpisz co najmniej {min} znak.',
    'fieldRefused.minLength.few': 'Wpisz co najmniej {min} znaki.',
    'fieldRefused.minLength.many': 'Wpisz co najmniej {min} znaków.',
    'fieldRefused.minLength.other': 'Wpisz co najmniej {min} znaku.',
    'fieldRefused.maxLength.one': 'Wpisz najwyżej {max} znak.',
    'fieldRefused.maxLength.few': 'Wpisz najwyżej {max} znaki.',
    'fieldRefused.maxLength.many': 'Wpisz najwyżej {max} znaków.',
    'fieldRefused.maxLength.other': 'Wpisz najwyżej {max} znaku.',
    'fieldRefused.year': 'Wpisz rok, na przykład {year}.',
    'fieldRefused.pattern': 'Wpisz w formie, której wymaga to pole.',
    'fieldRefused.date': 'Wpisz datę.',
    'fieldRefused.calendarDate': 'Wpisz datę, która istnieje w kalendarzu.',
    'fieldRefused.wholeRange': 'Wpisz liczbę całkowitą od {min} do {max}.',
    'fieldRefused.wholeAtLeast':
      'Wpisz liczbę całkowitą nie mniejszą niż {min}.',
    'fieldRefused.wholeAtMost': 'Wpisz liczbę całkowitą nie większą niż {max}.',
    'fieldRefused.whole': 'Wpisz liczbę całkowitą.',
    'fieldRefused.number':
      'Wpisz liczbę większą od zera, na przykład 2 lub 1,5.',
    'fieldRefused.positive': 'Wpisz kwotę większą od zera.',
    'fieldRefused.decimals': 'Użyj najwyżej {max} miejsc po przecinku.',
    'fieldRefused.money': 'Wpisz kwotę, na przykład {example}.',
    'fieldRefused.boolean': 'Wybierz tak lub nie.',
    'fieldRefused.enum': 'Wybierz jedną z opcji.',
    'fieldRefused.minItems.one': 'Wybierz co najmniej {min} opcję.',
    'fieldRefused.minItems.few': 'Wybierz co najmniej {min} opcje.',
    'fieldRefused.minItems.many': 'Wybierz co najmniej {min} opcji.',
    'fieldRefused.minItems.other': 'Wybierz co najmniej {min} opcji.',
    'fieldRefused.maxItems.one': 'Wybierz najwyżej {max} opcję.',
    'fieldRefused.maxItems.few': 'Wybierz najwyżej {max} opcje.',
    'fieldRefused.maxItems.many': 'Wybierz najwyżej {max} opcji.',
    'fieldRefused.maxItems.other': 'Wybierz najwyżej {max} opcji.',
    'fieldRefused.onOrAfter':
      'Wybierz datę końcową nie wcześniejszą niż data początkowa, {date}.',
    'fieldRefused.unknown':
      'W księgach nie ma pozycji o nazwie „{value}”. Wybierz z listy.',
    'fieldRefused.fallback':
      'Tej wartości nie można tu użyć. Zmień ją i spróbuj ponownie.',
    'overdue.dueHelp':
      'Dni po terminie liczy się od terminu płatności każdej faktury (z warunków płatności albo ustawionego na wersji roboczej); faktura bez terminu liczy się od swojej daty.',
    'overdue.none.receivable.one':
      'Na {date} żaden klient nie ma faktury co najmniej {count} dzień po terminie.',
    'overdue.none.receivable.few':
      'Na {date} żaden klient nie ma faktury co najmniej {count} dni po terminie.',
    'overdue.none.receivable.many':
      'Na {date} żaden klient nie ma faktury co najmniej {count} dni po terminie.',
    'overdue.none.receivable.other':
      'Na {date} żaden klient nie ma faktury co najmniej {count} dnia po terminie.',
    'overdue.none.payable.one':
      'Na {date} żaden dostawca nie ma faktury co najmniej {count} dzień po terminie.',
    'overdue.none.payable.few':
      'Na {date} żaden dostawca nie ma faktury co najmniej {count} dni po terminie.',
    'overdue.none.payable.many':
      'Na {date} żaden dostawca nie ma faktury co najmniej {count} dni po terminie.',
    'overdue.none.payable.other':
      'Na {date} żaden dostawca nie ma faktury co najmniej {count} dnia po terminie.',
    'overdue.summary.receivable.one':
      '{count} klient z zaległymi fakturami na {date}: do zapłaty {total}.',
    'overdue.summary.receivable.few':
      '{count} klientów z zaległymi fakturami na {date}: do zapłaty {total}.',
    'overdue.summary.receivable.many':
      '{count} klientów z zaległymi fakturami na {date}: do zapłaty {total}.',
    'overdue.summary.receivable.other':
      '{count} klienta z zaległymi fakturami na {date}: do zapłaty {total}.',
    'overdue.summary.payable.one':
      '{count} dostawca z zaległymi fakturami na {date}: do zapłaty {total}.',
    'overdue.summary.payable.few':
      '{count} dostawców z zaległymi fakturami na {date}: do zapłaty {total}.',
    'overdue.summary.payable.many':
      '{count} dostawców z zaległymi fakturami na {date}: do zapłaty {total}.',
    'overdue.summary.payable.other':
      '{count} dostawcy z zaległymi fakturami na {date}: do zapłaty {total}.',
    'overdue.col.document': 'Dokument',
    'overdue.col.date': 'Data',
    'overdue.col.due': 'Termin',
    'overdue.col.days': 'Dni po terminie',
    'overdue.col.outstanding': 'Do zapłaty',
    // Issue 236 round 3: the Collections page and a customer's page.
    'collections.title': 'Windykacja',
    'collections.intro':
      'Do kogo zadzwonić w tym tygodniu i dlaczego: faktury do upomnienia w pierwszej kolejności, według tego, jak zwykle płaci każdy klient. Wysyłanie przypomnień odbywa się poza Pacioli.',
    'collections.everythingOverdue': 'Wszystkie zaległości',
    'collections.within': 'Termin w ciągu (dni)',
    'collections.withinRefused': 'Wpisz całkowitą liczbę dni od 1 do {max}.',
    'collections.none': 'W tym tygodniu nie ma czego upominać.',
    'collections.noHistory':
      'Mniej niż 3 faktury zapłacone w ostatnich {days} dniach, więc nie ma jeszcze zwykłego opóźnienia: każda faktura jest oczekiwana w terminie płatności.',
    'collections.callThisWeek':
      'Do zadzwonienia w tym tygodniu: {shown} z {count}',
    'collections.showAll': 'Pokaż wszystkie',
    'collections.showFewer': 'Pokaż pierwsze 3',
    'collections.totals': 'Cała lista, łącznie z niepokazanymi:',
    'collections.groupTotal': '{group} {count}, {total}',
    'collections.group.A': 'Później niż zwykle',
    'collections.group.B': 'Po terminie',
    'collections.group.C': 'Wkrótce termin',
    'collections.creditLeft': 'Nadpłata klienta, {amount}, pokrywa część.',
    'collections.noContact': 'Brak telefonu i e-maila',
    'collections.howTheyPay': 'Jak płaci',
    'collections.stretch.title': 'Płaci później niż wcześniej',
    'collections.stretch.line':
      '{party}: średnio {recent} dni po terminie w ostatnich 90 dniach, wcześniej {prior} (o {difference} więcej).',
    'collections.stretch.open': 'Otwarte {open}, po terminie {overdue}.',
    'collections.apart.title': 'Odłożone ({count})',
    'collections.apart.recorded': 'płatność jest w trakcie księgowania:',
    'collections.apart.credit':
      'pokrywa ją nadpłata klienta (wykorzystano {amount}).',
    'collections.notEnoughHistory.one':
      '{count} klient ma zbyt krótką historię, by ocenić, czy płaci później niż wcześniej.',
    'collections.notEnoughHistory.few':
      '{count} klientów ma zbyt krótką historię, by ocenić, czy płacą później niż wcześniej.',
    'collections.notEnoughHistory.many':
      '{count} klientów ma zbyt krótką historię, by ocenić, czy płacą później niż wcześniej.',
    'collections.notEnoughHistory.other':
      '{count} klienta ma zbyt krótką historię, by ocenić, czy płacą później niż wcześniej.',
    'collections.onTime': 'w terminie',
    'collections.daysLate.one': '{count} dzień po terminie',
    'collections.daysLate.few': '{count} dni po terminie',
    'collections.daysLate.many': '{count} dni po terminie',
    'collections.daysLate.other': '{count} dnia po terminie',
    'collections.daysEarly.one': '{count} dzień przed terminem',
    'collections.daysEarly.few': '{count} dni przed terminem',
    'collections.daysEarly.many': '{count} dni przed terminem',
    'collections.daysEarly.other': '{count} dnia przed terminem',
    'collections.usual.customer.one': 'Zwykle płaci {delay} ({count} faktura).',
    'collections.usual.customer.few': 'Zwykle płaci {delay} ({count} faktury).',
    'collections.usual.customer.many': 'Zwykle płaci {delay} ({count} faktur).',
    'collections.usual.customer.other':
      'Zwykle płaci {delay} ({count} faktury).',
    'collections.usual.company':
      'Za mało własnych faktur; klienci firmy zwykle płacą {delay}.',
    'collections.overdueDays.one': '{count} dzień po terminie.',
    'collections.overdueDays.few': '{count} dni po terminie.',
    'collections.overdueDays.many': '{count} dni po terminie.',
    'collections.overdueDays.other': '{count} dnia po terminie.',
    'collections.dueOn': 'Termin {date}.',
    'collections.expect': 'Spodziewana zapłata około {date}.',
    'collections.party.intro':
      'Jak płaci ten klient: z płatności zapisanych do jego faktur. Tylko do odczytu.',
    'collections.party.none': 'Dla tego klienta nic jeszcze nie zapisano.',
    'collections.party.noFigure':
      'Brak płatności od klienta w ostatnich {days} dniach, więc nie ma własnej liczby.',
    'collections.party.figure.one':
      'Średnio {days} dni po terminie ({count} faktura); liczba ujemna to przed terminem.',
    'collections.party.figure.few':
      'Średnio {days} dni po terminie ({count} faktury); liczba ujemna to przed terminem.',
    'collections.party.figure.many':
      'Średnio {days} dni po terminie ({count} faktur); liczba ujemna to przed terminem.',
    'collections.party.figure.other':
      'Średnio {days} dni po terminie ({count} faktury); liczba ujemna to przed terminem.',
    'collections.party.onTime':
      '{percent}% zapłacono w terminie lub wcześniej, według kwoty.',
    'collections.party.noDelay':
      'Brak zwykłego opóźnienia: faktura jest oczekiwana w terminie płatności.',
    'collections.party.open': 'Otwarte {open}, w tym po terminie {overdue}.',
    'collections.party.statement': 'Wyciąg rozrachunków',
    'collections.party.events': 'Płatności od {from} do {to}',
    'collections.party.noEvents': 'Brak płatności w tym okresie.',
    'collections.party.withoutCash.one':
      '{count} faktura rozliczona bez gotówki (zaliczka, kompensata lub odpis): {amount}, nieliczona.',
    'collections.party.withoutCash.few':
      '{count} faktury rozliczone bez gotówki (zaliczka, kompensata lub odpis): {amount}, nieliczone.',
    'collections.party.withoutCash.many':
      '{count} faktur rozliczonych bez gotówki (zaliczka, kompensata lub odpis): {amount}, nieliczonych.',
    'collections.party.withoutCash.other':
      '{count} faktury rozliczonej bez gotówki (zaliczka, kompensata lub odpis): {amount}, nieliczonej.',
    'collections.col.date': 'Zapłacono',
    'collections.col.invoice': 'Faktura',
    'collections.col.document': 'Rozliczona przez',
    'collections.col.due': 'Termin',
    'collections.col.days': 'Dni po terminie',
    'collections.col.amount': 'Kwota',
    'collections.col.weight': 'Liczone',
    'collections.noCash': 'bez gotówki',
    'overdue.toCollections': 'Do kogo zadzwonić najpierw',
    // r27: #19, links between invoices and receipts or shipments.
    'links.title': 'Przyjęcia, wydania i faktury',
    'links.madeFrom': 'Utworzono z',
    'links.transfers': 'Przyjęto lub wydano na jej podstawie:',
    'links.invoices': 'Faktury utworzone z tego dokumentu:',
    'links.notReceived': 'Jeszcze nieprzyjęte (w jednostce magazynowej)',
    'links.notShipped': 'Jeszcze niewydane (w jednostce magazynowej)',
    'links.allReceived': 'Przyjęto całość.',
    'links.allShipped': 'Wydano całość.',
    'links.col.item': 'Pozycja',
    'links.col.quantity': 'Ilość',
    // r27: #20, where a batch or serial number is.
    'nav.stockTrace': 'Partie i numery seryjne',
    'stock.trace.title': 'Partie i numery seryjne',
    'stock.trace.intro':
      'Gdzie jest partia lub numer seryjny na dany dzień, według księgi magazynowej, i jak się przemieszczały. Wyszukaj pozycję, aby zobaczyć jej partie i numery seryjne.',
    'stock.trace.intro.owner': 'Gdzie jest partia lub numer seryjny na dany dzień i jak się przemieszczały. Wyszukaj pozycję, aby zobaczyć jej partie i numery seryjne.',
    'stock.trace.kind': 'Szukaj',
    'stock.trace.kind.item': 'Pozycja',
    'stock.trace.kind.batch': 'Partia',
    'stock.trace.kind.serial': 'Numer seryjny',
    'stock.trace.find': 'Znajdź',
    'stock.trace.ask': 'Podaj pozycję, partię lub numer seryjny.',
    'stock.trace.notFound': 'Nie znaleziono: {value}',
    'stock.trace.made': 'Wyprodukowano',
    'stock.trace.expires': 'Ważne do',
    'stock.trace.where': 'Gdzie jest {date}',
    'stock.trace.noneHere': 'Brak na stanie {date}.',
    'stock.trace.notInStock': 'Nie ma na stanie',
    'stock.trace.status': 'Status',
    'stock.trace.inconsistent':
      'Zapisany status ({status}) i księga magazynowa się nie zgadzają. Powiadom osobę prowadzącą magazyn.',
    'stock.trace.disagree': 'status i księga się nie zgadzają',
    'stock.trace.movements': 'Ruchy',
    'stock.trace.noMovements': 'Brak ruchów do tego dnia.',
    'stock.trace.document': 'Dokument',
    'stock.trace.batches': 'Partie',
    'stock.trace.serials': 'Numery seryjne ({inStock} na stanie)',
    'stock.trace.noBatches': 'Ta pozycja nie ma partii.',
    'stock.trace.noSerials': 'Ta pozycja nie ma numerów seryjnych.',
    'stock.serialStatus.Active': 'Aktywny (na stanie)',
    'stock.serialStatus.Inactive': 'Nieaktywny (nieprzyjęty)',
    'stock.serialStatus.Delivered': 'Wydany',
    'status.invalid': 'NIEPRAWIDŁOWE',
    'status.unverifiable': 'Wymaga nowej prośby',

    'flag.unbalanced': 'Sumy się nie bilansują',
    'flag.unbalancedDocs': 'Niezbilansowany dokument',
    'flag.integrity': 'Problem z integralnością',
    'flag.vatWrongSide': 'Zły szablon podatku',
    'flag.vatCut': 'VAT 8% już nie działa',
    'flag.vatCutLeft': 'Możliwe, że VAT 8%',
    'flag.vatNotDeducted': 'VAT nie do odliczenia',
    'flag.vatInCostLeft':
      'Zostawia kwotę na 3389',
    'vatCut.titleEnded': 'VAT 8% po końcu tej stawki',
    'vatCut.titleKept': 'VAT 8% zostaje na późniejszej fakturze',
    'vatNotDeducted.title':
      'VAT, którego nie można odliczyć',
    'vatNotDeducted.who.micro':
      'Firma płaci VAT jako procent przychodu (grupa {group}), więc nie odlicza VAT od zakupów.',
    'vatNotDeducted.who.household':
      'Działalność gospodarstwa domowego nie odlicza VAT od zakupów.',
    'vatNotDeducted.who.landlord':
      'Osoba fizyczna wynajmująca nieruchomości nie odlicza VAT od zakupów.',
    'vatNotDeducted.puts':
      'Ten dokument księguje {amount} na koncie 133, jakby można go było odliczyć. Ten VAT należy do kosztu.',
    'vatNotDeducted.putsMany':
      'Te dokumenty ({count}) księgują razem {amount} na koncie 133, jakby można go było odliczyć. Ten VAT należy do kosztu.',
    'vatNotDeducted.approvedEntry':
      'Zatwierdzonego zapisu księgowego nie można zmienić ani usunąć. Pozwól go zaksięgować, a potem poproś agenta, aby go anulował i przygotował ponownie, z VAT na koncie kosztów lub aktywów zamiast na koncie 133. Jeśli jego miesiąc będzie już zamknięty albo zapis dotyczy towarów w magazynie, najpierw zapytaj księgowego.',
    'vatNotDeducted.eachListed': 'Dla każdego dokumentu z listy:',
    'vatNotDeducted.each':
      'Odrzuć tę paczkę. Potem, dla każdego dokumentu z listy:',
    'vatNotDeducted.incomeTax':
      'Jeśli tak zostanie, koszty będą za niskie, a podatek dochodowy za wysoki.',
    'vatNotDeducted.reject.entry':
      'Odrzuć i poproś agenta, aby ujął VAT na koncie kosztów lub aktywów zamiast na koncie 133. W przypadku towarów w magazynie najpierw zapytaj księgowego.',
    'vatNotDeducted.template':
      'Powstał z szablonu cyklicznego {name}: poproś agenta o zmianę także szablonu, inaczej następny będzie taki sam.',
    'vatNotDeducted.draft.entry':
      'Poproś agenta, aby ujął VAT na koncie kosztów lub aktywów zamiast na koncie 133. W przypadku towarów w magazynie najpierw zapytaj księgowego.',
    'vatInCost.title':
      'VAT w koszcie',
    'vatInCost.is':
      'VAT z tej faktury, {amount}, jest częścią kosztu.',
    'vatInCost.isMany':
      'VAT z tych faktur ({count}), razem {amount}, jest częścią kosztu.',
    'vatInCost.priceMore':
      '{item}: ta faktura z VAT jest o {amount} wyższa niż przyjęcie {receipts}. Ta kwota zostałaby na towarach otrzymanych, a niezafakturowanych (3389). Porównaj oba dokumenty z fakturą dostawcy i poproś agenta o poprawienie błędnego. Jeśli część towarów już sprzedano, najpierw zapytaj księgowego.',
    'vatInCost.priceLess':
      '{item}: ta faktura z VAT jest o {amount} niższa niż przyjęcie {receipts}. Ta kwota zostałaby na towarach otrzymanych, a niezafakturowanych (3389). Porównaj oba dokumenty z fakturą dostawcy i poproś agenta o poprawienie błędnego. Jeśli część towarów już sprzedano, najpierw zapytaj księgowego.',
    'vatInCost.otherReceipt':
      '{item}: towar przyjęto dokumentem {receipts}, ale tej faktury nie utworzono z tego przyjęcia. Kwota {amount} zostałaby na towarach otrzymanych, a niezafakturowanych (3389). Poproś agenta, aby usunął tę fakturę i utworzył ją z przyjęcia.',
    'vatInCost.otherReceiptPrice':
      '{item}: towar przyjęto dokumentem {receipts}, ale tej faktury nie utworzono z tego przyjęcia. Różnica zostałaby na towarach otrzymanych, a niezafakturowanych (3389). Poproś agenta, aby usunął tę fakturę i utworzył ją z przyjęcia.',
    'vatInCost.receiptsFit':
      '{item}: pasuje kilka przyjęć ({receipts}). Powiedz agentowi, którym przyjęto te towary, i poproś o utworzenie faktury z tego przyjęcia. Inaczej VAT zostałby na towarach otrzymanych, a niezafakturowanych (3389).',
    'vatInCost.severalReceipts':
      '{item}: towar przyjęto dokumentami {receipts}, a fakturę można utworzyć tylko z jednego przyjęcia. Różnica zostałaby na towarach otrzymanych, a niezafakturowanych (3389). Poproś agenta, aby anulował te przyjęcia, wprowadził je ponownie w cenie z VAT i ponownie przygotował fakturę. Jeśli część towarów już sprzedano, najpierw zapytaj księgowego.',
    'vatInCost.notReceived':
      '{item}: nie ma jeszcze przyjęcia. Gdy ta faktura będzie zaksięgowana, poproś agenta o utworzenie z niej przyjęcia, aby towar wszedł do magazynu w cenie z VAT.',
    'vatInCost.earlierYear':
      '{amount} VAT dotyczy towarów, które opuściły magazyn we wcześniejszym roku obrotowym. Ta faktura ujęłaby tę kwotę w kosztach bieżącego roku. Zapytaj księgowego, zanim zostanie zaksięgowana.',
    'vatInCost.reject':
      'Aby to poprawić, najpierw odrzuć wniosek.',
    'vatInCost.rejectBatch':
      'Aby poprawić te faktury, najpierw odrzuć tę paczkę.',
    'vatInCost.approved':
      'To jest już zatwierdzone, więc poproś agenta, aby nie księgował, dopóki to nie zostanie wyjaśnione.',
    'vatCutLeft.title': 'VAT 10% na towary lub usługi dostarczone, gdy obowiązywało 8%',
    'vatCutLeft.approval':
      'Sprawdź, jaką stawkę miały te towary lub usługi w dniu dostawy. Jeśli 10%, ta uwaga nie jest powodem do odrzucenia: niektóre towary i usługi nigdy nie miały 8%. Jeśli 8%, klient zapłaciłby za dużo VAT: odrzuć tę prośbę i poproś agenta, aby przygotował fakturę ponownie z 8%.',
    'vatCutLeft.batch':
      'Sprawdź, jaką stawkę miały te towary lub usługi w dniu dostawy. Jeśli 10%, ta uwaga nie jest powodem do odrzucenia: niektóre towary i usługi nigdy nie miały 8%. Jeśli 8%, klient zapłaciłby za dużo VAT: odrzuć tę paczkę i poproś agenta, aby przygotował tę fakturę ponownie z 8%.',
    'vatCutLeft.draft':
      'Sprawdź, jaką stawkę miały te towary lub usługi w dniu dostawy. Jeśli 10%, nic nie trzeba zmieniać: niektóre towary i usługi nigdy nie miały 8%. Jeśli 8%, klient zapłaciłby za dużo VAT: poproś agenta, aby przygotował fakturę ponownie z 8%.',
    'vatCutLeft.issued':
      'Sprawdź, jaką stawkę miały te towary lub usługi w dniu dostawy. Jeśli 10%, ta uwaga nie jest powodem do odrzucenia: niektóre towary i usługi nigdy nie miały 8%. Jeśli 8%, klientowi naliczono za dużo VAT i trzeba skorygować samą fakturę VAT już mu wystawioną. Pacioli zostawia ten szkic tak, jak wystawiono fakturę: odrzucenie jej nie koryguje. Zapytaj księgowego.',
    'vatCutLeft.part':
      'Gdy do tego dnia wydano tylko część wiersza, ta część trafia na osobną fakturę z 8%, a reszta na inną z 10%.',
    'vatCutLeft.unchecked': 'Księgowy jeszcze tego nie sprawdził.',
    'vatReturn.cutTitle':
      '8% po końcu stawki',
    'vatReturn.cutWhy':
      'Te faktury mają VAT 8% i datę po ostatnim dniu tej stawki. Deklaracja liczy je tak, jak zaksięgowano. 8% może nadal być poprawne, jeśli towar lub usługę dostarczono najpóźniej tego dnia. Zapytaj księgowego przed złożeniem. Jeśli faktura dostawcy jest błędna, koryguje ją dostawca.',
    'vatReturn.cutKept':
      'Te sprzedaże zachowują 8%, bo dostarczono je, gdy stawka obowiązywała. Deklaracja liczy je według daty księgowania. Zapytaj księgowego, czy ich VAT należy do deklaracji za okres dostawy.',
    'vatCutRow.showAll':
      'Pokaż wszystkie ({n})',
    'vatCutRow.fewer':
      'Pokaż mniej',
    'vatCutRow.title':
      'Stawka VAT 8%',
    'vatCutRow.applies':
      'Obowiązuje do {date} ({basis})',
    'vatCutRow.ended':
      'Skończyła się {date} ({basis})',
    'vatCutRow.help':
      'Po tym dniu nowa sprzedaż z 8% jest odrzucana, chyba że towar lub usługę dostarczono wcześniej. Faktury dostawców zostają takie, jakie są.',
    'vatCutRow.none':
      'Nic w księgach nie używa 8%.',
    'vatCutRow.still':
      'Nadal z 8%:',
    'vatCutRow.list.items':
      'Pozycje ({n}):',
    'vatCutRow.list.recurring':
      'Dokumenty cykliczne ({n}):',
    'vatCutRow.list.orders':
      'Otwarte zamówienia ({n}):',
    'vatCutRow.list.quotes':
      'Otwarte oferty ({n}):',
    'vatCutRow.list.drafts':
      'Szkice z datą po jej końcu ({n}):',
    'vatCutRow.more':
      ' i jeszcze {n}',
    'vatCutRow.next':
      'Zapytaj księgowego, jaką stawkę dostanie każda pozycja (zwykle 10%), a potem poproś agenta o zmianę, gdy 8% się skończy.',
    'vatCutRow.formHelp':
      'Zapisz to dopiero, gdy państwo to ogłosi. Pozwala na sprzedaż z 8% w tych dniach. Nie zmienia gotowych dokumentów.',
    'vatCutRow.cleared':
      'Bez przedłużenia. Zapis cofnie to, co było zapisane.',
    'vatCutRow.row':
      'Przedłużenie {n}',
    'vatCutRow.through':
      'Ostatni dzień z 8%',
    'vatCutRow.from':
      'Pierwszy dzień z 8% (opcjonalnie)',
    'vatCutRow.fromHelp':
      'Zostaw puste, gdy nie ma przerwy: zacznie się dzień po końcu stawki.',
    'vatCutRow.basis':
      'Uchwała lub dekret',
    'vatCutRow.basisHelp':
      'Z numerem, np. Dekret 174/2025/NĐ-CP.',
    'vatCutRow.add':
      'Dodaj przedłużenie',
    'vatCutRow.remove':
      'Usuń',
    'vatCutRow.removeLabel':
      'Usuń przedłużenie {n}',
    'vatCutRow.need.through':
      'Podaj ostatni dzień.',
    'vatCutRow.need.basis':
      'Podaj uchwałę lub dekret.',
    'vatCutRow.wrong.from':
      'Pierwszy dzień musi być po dotychczasowym ostatnim dniu i w ciągu roku. Sprawdź rok.',
    'vatCutRow.wrong.through':
      'Ostatni dzień musi być nie wcześniej niż pierwszy, w ciągu dwóch lat i po dotychczasowym ostatnim dniu. Sprawdź rok.',
    'vatCutRow.wrong.basis':
      'Podaj też numer aktu.',
    'vatCutRow.saved':
      'Zapisano. Zarejestrowano jako {id}.',
    'till.vatCut.title':
      'Stawka 8% już nie obowiązuje',
    'till.vatCut.body':
      'Nadal sprzedawane z 8%, które skończyło się {date}: {items}. Możesz sprzedawać dalej. Powiedz właścicielowi: te pozycje potrzebują innej stawki.',

    'batch.title': 'Pakiet {id}',
    'batch.action':
      'Zatwierdzenie księguje każdy dokument poniżej, każdy dokładnie tak, jak go wymieniono, gdy agent o to prosił.',
    'batch.requested': 'Wnioskujący: {who}, {at}',
    'batch.reason': 'Uzasadnienie agenta',
    'batch.documents': 'Dokumenty',
    'batch.posted': 'Zaksięgowano {posted} z {documents}',
    'batch.dates': 'Daty',
    'batch.hash': 'Skrót pakietu',
    'batch.integrity': 'Integralność',
    'batch.integrityOk':
      'Sprawdzone: skrót każdego dokumentu zgadza się ze skrótem pakietu',
    'batch.integrityBad': 'BŁĄD: {problem}. Nie zatwierdzaj.',
    'batch.summary': 'Co księguje ten pakiet, według kont',
    'batch.col.account': 'Konto',
    'batch.col.debit': 'Wn',
    'batch.col.credit': 'Ma',
    'batch.total': 'Razem',
    'batch.unbalanced':
      'Sumy się nie bilansują: Wn {debit}, Ma {credit}, różnica {difference}. Nie zatwierdzaj, dopóki to nie zostanie wyjaśnione.',
    'batch.unbalancedPartial':
      'Dokumenty ujęte częściowo: {count} (wymienione poniżej). Mogą wyjaśniać różnicę; sprawdź je.',
    'batch.partial': 'Ujęte częściowo',
    'batch.notCurrent':
      'Dokumenty zmienione od wniosku: {count}. Zatwierdzenie zostanie odrzucone; poproś agenta o nowy wniosek.',
    'batch.closesStale': 'Nieaktualne zamknięcia roku: {count}.',
    'batch.closesStaleWayOut': 'Odrzuć pakiet, a agent przygotuje zamknięcie od nowa.',
    'batch.householdYearStartWayOut': 'Odrzuć pakiet, a agent usunie ten zapis. Nic go nie zastąpi.',
    'batch.householdYearStartRest': 'Potem ponownie poprosi o zatwierdzenie pozostałych dokumentów.',
    'settled.only': '{document} rozlicza {amount} z {invoice}, a do rozliczenia zostało tylko {owes}.',
    'settled.onlyAfter': '{document} rozlicza {amount} z {invoice}, a po wcześniejszych dokumentach tego pakietu do rozliczenia zostaje tylko {owes}.',
    'settled.nothing': '{document} rozlicza {amount} z {invoice}, a nie ma tam już nic do rozliczenia.',
    'settled.nothingAfter': '{document} rozlicza {amount} z {invoice}, a po wcześniejszych dokumentach tego pakietu nie ma tam już nic do rozliczenia.',
    'settled.cancelled': '{document} rozlicza {invoice}, a {invoice} anulowano.',
    'settled.reject': 'Nic nie zatwierdzono. Odrzuć tę prośbę.',
    'settled.rejectBatch': 'Nic nie zatwierdzono. Odrzuć pakiet.',
    'settled.again': 'Potem {name} trzeba przygotować od nowa na kwotę nie większą niż {owes}.',
    'settled.part': 'Potem {name} trzeba przygotować od nowa, z kwotą dla {invoice} nie większą niż {owes}.',
    'settled.without': 'Potem {name} trzeba przygotować od nowa, bez {invoice}.',
    'settled.discard': 'Potem {name} trzeba usunąć.',
    'settled.rest': 'O zatwierdzenie pozostałych dokumentów pakietu trzeba poprosić ponownie.',
    'batch.unbalancedDocs':
      'Dokumenty, które nie bilansują się tak, jak zostałyby zaksięgowane: {count}. Księga by je odrzuciła. Odrzuć pakiet i poproś agenta o poprawki.',
    'batch.docList': 'Dokumenty w kolejności księgowania',
    'batch.col.position': 'Lp.',
    'batch.col.document': 'Dokument',
    'batch.col.hash': 'Skrót treści',
    'batch.col.posted': 'Zaksięgowano',
    'batch.open': 'Pokaż treść',
    'batch.close': 'Ukryj treść',
    'batch.expandAll': 'Pokaż wszystko',
    'batch.collapseAll': 'Ukryj wszystko',
    'batch.noSnapshot': 'Dla tego dokumentu nie zwrócono zapisanej treści.',

    'doc.unbalanced':
      'Ten dokument się nie bilansuje: Wn {debit}, Ma {credit}.',
    // Task dw2 v2 (issue 245): a discounted batch item's lines.
    'doc.linesInBatch':
      'Zapisy księgowe tego dokumentu nie są tu pokazane: wyliczone z samego dokumentu pomijają rabat. To, co zostanie zaksięgowane, razem z rabatem, jest w podpisanych wierszach partii w sekcji „{posts}”.',
    'doc.unbalancedShort': 'Nie bilansuje się',
    'doc.cancel':
      'ANULOWANIE: zatwierdzenie zapisuje storna wszystkich pozycji poniżej.',
    'doc.post':
      'Zatwierdzenie księguje ten szkic dokładnie tak, jak go pokazano.',
    'doc.lines': 'Zapisy księgowe',
    'doc.linesIn': 'Zapisy księgowe (kwoty w {currency})',
    // Task ac1 (issue 253): a line's own discount, in its row.
    'doc.lineDiscount.off': 'Rabat {how}',
    'doc.lineDiscount.each': '{amount} na jednostkę',
    'doc.lineDiscount.net': 'Po rabacie',
    'doc.items': 'Pozycje',
    'doc.taxes': 'Podatki',
    'doc.references': 'Rozliczenie z',
    'doc.col.account': 'Konto',
    'doc.col.party': 'Kontrahent',
    'doc.col.debit': 'Wn',
    'doc.col.credit': 'Ma',
    'doc.col.currency': 'Waluta',
    'doc.col.foreign': 'Kwota w walucie',
    'doc.col.rate': 'Kurs',
    'doc.col.item': 'Pozycja',
    'doc.col.quantity': 'Ilość',
    'doc.col.rate2': 'Cena',
    'doc.col.amount': 'Kwota',
    'doc.col.tax': 'Podatek',
    'doc.col.taxRate': 'Stawka %',
    'doc.col.stated': 'Wykazany',
    'doc.col.type': 'Typ',
    'doc.col.name': 'Nazwa',
    'doc.total': 'Razem',
    'line.exchangeDifference': 'różnica kursowa',
    'line.fxAdjustment': 'korekta kursowa',
    'line.loyaltyPoints': 'wykorzystane punkty lojalnościowe: {count}',
    'line.loyaltyPointsBack': 'zwrócone punkty lojalnościowe: {count}',
    'pointsBack.title': 'Punkty lojalnościowe',
    'pointsBack.count.one': '{shown} punkt',
    'pointsBack.count.few': '{shown} punkty',
    'pointsBack.count.many': '{shown} punktów',
    'pointsBack.count.other': '{shown} punktu',
    'pointsBack.gives':
      'Zwraca {money}. Pozostałe {value} zapłacono punktami, więc zwraca {points}.',
    'pointsBack.givesOnly':
      'Całe {value} zapłacono punktami, więc zwraca {points}, bez pieniędzy.',
    'pointsBack.givesNone':
      'Zwraca {money}. Pozostałe {value} zapłacono punktami, ale nie wraca żaden punkt: punkty wracają tylko w całości, a ta część nie daje całego punktu. Jeśli z {sale} wróci więcej towaru, zwróć go razem.',
    'pointsBack.drafted':
      'W wersji roboczej zwrot obejmował {money} i {points}. Przeliczono go według obecnego stanu pozostałych zwrotów do {sale}.',
    'pointsBack.draftedInBatch':
      'W wersji roboczej zwrot obejmował {money} i {points}. Przeliczono go z uwzględnieniem wcześniejszych zwrotów do {sale}, także tych z tej partii.',
    'pointsBack.now':
      'To się zmieniło po prośbie o zatwierdzenie: teraz zwrot obejmowałby {money} i {points}. Nie można go zaksięgować, dopóki nie poprosisz ponownie o zatwierdzenie.',
    'pointsBack.asDrafted':
      'To dane z wersji roboczej. Zostaną przeliczone przy prośbie o zatwierdzenie.',
    'pointsBack.stays':
      'Cały towar z {sale} wrócił, ale {value} zapłacone punktami ({points}) nie wraca: zmieniono rabat lub podatek na zwrocie, więc towar wyszedł taniej niż przy sprzedaży.',
    'pointsBack.until': 'Ostatni dzień ich użycia: {date}.',
    'pointsBack.expired':
      'Te punkty wygasły. Ostatni dzień ich użycia: {date}.',
    'pointsBack.noExpiry': 'Nie wygasają.',
    'pointsBack.worthToday':
      'Na {sale} były warte {value}. W programie {program}, w którym klient jest dzisiaj, są warte {worth}.',
    'pointsBack.use.none':
      'Klient nie jest teraz w żadnym programie lojalnościowym, więc nie użyje tych punktów, dopóki do jakiegoś nie dołączy.',
    'pointsBack.use.off':
      'Program {program} jest wyłączony, więc klient nie może użyć tych punktów. Włącz go albo przenieś klienta do innego programu.',
    'pointsBack.use.ended':
      'Program {program} się zakończył, więc klient nie może użyć tych punktów. Przedłuż go albo przenieś klienta do innego programu.',
    'pointsBack.use.usedUp':
      'Program {program} osiągnął limit użyć, więc klient nie może użyć tych punktów. Zwiększ limit albo przenieś klienta do innego programu.',
    'pointsSpent.title': 'Wykorzystane już punkty lojalnościowe',
    'pointsSpent.cancel':
      'Klient wykorzystał punkty przyznane za {sale}. Po jej anulowaniu żadna sprzedaż nie daje tych punktów:',
    'pointsSpent.cancelDone':
      'Klient wykorzystał punkty przyznane za {sale}, zanim ją anulowano. Teraz żadna sprzedaż nie daje tych punktów:',
    'pointsSpent.return':
      'Klient wykorzystał punkty przyznane za {sale}. Po zwrocie tych towarów żadna sprzedaż nie daje tych punktów:',
    'pointsSpent.returnDone':
      'Klient wykorzystał punkty przyznane za {sale}, zanim zwrócono te towary. Teraz żadna sprzedaż nie daje tych punktów:',
    'pointsSpent.used': '{points}: wykorzystane na {sale}.',
    'pointsSpent.usedWorth':
      '{points}: wykorzystane na {sale}, o wartości {value}.',
    'pointsSpent.inBatch':
      'Pakiet ocenia się w kolejności księgowania, od góry: po punktach, które dokumenty powyżej tego przyznają, wykorzystują lub odbierają.',
    'pointsSpent.stays':
      'Te sprzedaże się nie zmieniają, a punktów tych nie odejmuje się od punktów przyznanych później.',
    'pointsBack.cancel': 'Anulowanie odbiera klientowi {points} z tego zwrotu.',
    'partial.writeoff':
      'Odpisy i podatki od płatności nie są wyszczególnione w tych zapisach.',
    'partial.discount': 'Rabaty nie są wyszczególnione w tych zapisach.',
    // Issue 245 round 2 (task dw2): the Amounts box.
    'amounts.title': 'Kwoty',
    'amounts.lines': 'Pozycje, przed rabatem',
    'amounts.discountBefore': 'Rabat od całej faktury, przed podatkiem',
    'amounts.discountBeforePercent':
      'Rabat od całej faktury, przed podatkiem ({percent}%)',
    'amounts.discountAfter': 'Rabat od całej faktury, po podatku',
    'amounts.discountsLines': 'Rabaty na pozycjach, przed podatkiem',
    'amounts.discountsBothPercent':
      'Rabaty przed podatkiem: na pozycjach i {percent}% od całej faktury',
    // Task ac1 (issue 253): a line's own discount, as entered.
    'amounts.lineDiscount': '{item}: rabat',
    'amounts.lineDiscountEach': '{item}: rabat na jednostkę',
    'amounts.beforeTax': 'Razem przed podatkiem',
    'amounts.tax': 'Podatek',
    'amounts.total': 'Razem',
    // Task ac1 (issue 245): a payment with a write-off, named by its figures.
    'paymentMoney.received': 'faktycznie otrzymano {amount}',
    'paymentMoney.paid': 'faktycznie zapłacono {amount}',
    'paymentMoney.writtenOff': 'odpisano {amount}',
    'paymentMoney.settled': 'rozliczono {amount}',
    'amounts.settled': 'Rozliczone zadłużenie',
    'amounts.writtenOff': 'Odpisano',
    'amounts.received': 'Faktycznie otrzymano',
    'amounts.paidOut': 'Faktycznie zapłacono',
    'amounts.workedOut': 'Wyliczone z kwot samego dokumentu.',
    'amounts.asEntered':
      'Rabat tak, jak wpisano w dokumencie. Ta ramka nie rozbija jego wpływu na podatek i sumę.',
    'amounts.uncheckedSigned':
      'Rozbicia nie da się sprawdzić na podstawie pokazanych kwot. Przed decyzją sprawdź sumy powyżej i podpisane zapisy księgowe.',
    'amounts.unchecked':
      'Rozbicia nie da się sprawdzić na podstawie pokazanych kwot. Sprawdź sumy powyżej.',
    'settles.settled': 'Rozliczono',
    'partial.foreign': 'Zapisy walutowe są pokazane w walucie dokumentu.',

    'field.date': 'Data',
    'field.entryType': 'Rodzaj zapisu',
    'entryType.ClosingEntry': 'Zapis zamknięcia',
    'entryType.ExchangeRateRevaluation': 'Przeszacowanie kursowe',
    'entryType.DepreciationEntry': 'Zapis amortyzacji',
    'entryType.OpeningEntry': 'Zapis otwarcia',
    'entryType.WriteOffEntry': 'Zapis odpisu',
    'entryType.ExciseEntry': 'Zapis akcyzowy',
    'entryType.ContraEntry': 'Zapis kompensacyjny',
    'entryType.CreditNote': 'Nota uznaniowa',
    'entryType.DebitNote': 'Nota obciążeniowa',
    'entryType.CreditCardEntry': 'Zapis karty kredytowej',
    'entryType.CashEntry': 'Zapis kasowy',
    'entryType.BankEntry': 'Zapis bankowy',
    'entryType.JournalEntry': 'Polecenie księgowania',
    'batch.closesWayOutLinked': 'Odrzuć ten pakiet oraz {others}, a agent usunie szkice zamknięcia roku, także ten z pierwszego dnia następnego roku, i przygotuje zamknięcie od nowa.',
    'vatReturn.refused.notVnd': 'Deklaracja VAT 01/GTGT jest w VND, a ta firma prowadzi księgi w {currency}. Pacioli nie przygotowuje jej jeszcze z ksiąg w {currency}: potrzebna jest kwota każdego dokumentu w VND.',
    'einv.noSymbol.seriesSince': 'Nie wystawiono: gdy ją zatwierdzono, nie była ustawiona seria e-faktury (ký hiệu), więc nie ma symbolu ({rule}). Ustawienie serii później niczego tu nie zmieniło: zatwierdzono ją bez serii, więc nie można jej wystawić.',
    'distChecks.wages.noCodeLinked': 'Dla {party} nie podano kodu płacowego, więc Pacioli nie może ustalić, czy w {year} otrzymał(a) wynagrodzenie. Jeśli pracuje w firmie, podaj kod płacowy na {card}.',
    'distChecks.proportion.others': 'Wypłaty',
    'cardClearing.payout.waiting': 'Czeka na zatwierdzenie.',
    'cardClearing.payout.approved': 'Zatwierdzono: zaksięguj ją na jej stronie.',
    'cardClearing.refused.aboveClearingDraftedFlat': 'Wypłata {gross} z {date} to więcej, niż {account} może jeszcze wypłacić: {available}. Saldo wynosi {balance}, a {drafted} jest już przygotowane jako wypłaty. Nie może wyjść więcej, niż wpłynęło; obciążenie zwrotne lub rezerwa to osobny zapis. Nic nie przygotowano.',
    'cardClearing.refused.aboveClearingFlat': 'Wypłata {gross} z {date} to więcej niż saldo konta {account}: {balance}. Nie może wyjść więcej, niż wpłynęło; obciążenie zwrotne lub rezerwa to osobny zapis. Nic nie przygotowano.',
    'cardClearing.payout.doneNoFees': 'Przygotowano wypłatę {name} z {date}: {gross} z {account}, {net} na {bank}.',
    'cardClearing.settings.saveOn': 'Zapisz rozliczanie kart',
    'scheduleC.refused.notUs': 'Schedule C jest dla amerykańskich jednoosobowych działalności i jednoosobowych LLC; ta firma nie jest w USA.',
    'settings.orgType.sElectionHeld': 'Wybór statusu S jest już ustawiony od {date}. Aby zaczął się w tym roku, wybierz: {c}, aby go cofnąć, a potem: {s} od tego roku.',
    'payrollTaxes.note.f940_deposit_to_earlier_year': '{amount} wpłacone {date} poszło najpierw na FUTA za {year} (FUTA spłaca się od najstarszego roku, a za {year} jeszcze zalegano), nie na ten kwartał. Jeśli za {year} zapłacono w inny sposób, zaksięguj tę wpłatę na FUTA Payable z datą jej dokonania.',
    'payrollTaxes.f940Year.outside': 'Jeśli kwotę za {year} zapłacono poza FUTA Payable, zaksięguj tę wpłatę na FUTA Payable, a wiersz 13 wzrośnie o nią.',
    'payrollTaxes.f940Year.rest': 'FUTA spłaca się od najstarszego roku, więc {rest} z wpłat dokonanych od {from} poszło na {year} ponad to, co należy się za kwartały {thisYear}, a wiersz 13 jest tu o tyle niższy.',
    'payrollTaxes.f940Year.tookRest': 'FUTA spłaca się od najstarszego roku, więc {took} z wpłat dokonanych od {from} poszło na {year} przed tym rokiem, a kolejne {rest} poszło na {year} ponad to, co należy się za kwartały {thisYear}; łącznie wiersz 13 jest tu niższy o {total}.',
    'payrollTaxes.f940Year.took': 'FUTA spłaca się od najstarszego roku, więc {took} z wpłat dokonanych od {from} poszło na {year} przed tym rokiem, a wiersz 13 jest tu o tyle niższy.',
    'payrollTaxes.f940Year.formPaid': 'Form 940 za {year} wynosi {form} (o {shortfall} więcej niż zapisy na FUTA Payable za {year}: obniżenie ulgi nienaliczone w księgach), a {paid} z tego zapłacono w terminie ({due}).',
    'payrollTaxes.f940Year.form': 'Form 940 za {year} wynosi {form} (o {shortfall} więcej niż zapisy na FUTA Payable za {year}: obniżenie ulgi nienaliczone w księgach).',
    'field.referenceNumber': 'Numer referencyjny',
    'field.referenceDate': 'Data referencyjna',
    'field.remark': 'Uwagi',
    'field.revaluationBasis': 'Podstawa przeszacowania',
    'field.paymentType': 'Rodzaj płatności',
    'field.party': 'Kontrahent',
    'field.paymentMethod': 'Metoda',
    'field.amount': 'Kwota',
    'field.cashAccount': 'Konto kasowe lub bankowe',
    'field.partyAccount': 'Konto kontrahenta',
    'field.outstandingAmount': 'Do zapłaty',
    'field.outstandingIn': 'Pozostało do zapłaty ({currency})',
    'field.currency': 'Waluta',
    'field.exchangeRate': 'Kurs wymiany',
    // Issue 276: a rate for đồng, as the bank prints it (lib/bankRate).
    'rate.dongFor': '{rate} VND za 1 {currency}',
    'field.referenceId': 'Identyfikator referencyjny',
    'field.clearanceDate': 'Data rozliczenia',
    'field.writeoff': 'Odpis',
    'field.returnAgainst': 'Zwrot do',
    'field.returnReason': 'Powód',
    'field.netTotal': 'Razem netto',
    'field.grandTotal': 'Razem brutto',
    'field.baseGrandTotal': 'Razem brutto (waluta firmy)',

    'single.title': 'Zatwierdzenie {id}',
    'single.hash': 'Skrót treści',
    'single.integrityOk':
      'Sprawdzone: skrót poniższej treści zgadza się ze skrótem treści',
    'single.integrityBad':
      'BŁĄD: skrót treści się nie zgadza; to zatwierdzenie zmieniono poza Pacioli. Nie zatwierdzaj.',
    'single.current': 'Dokument teraz',
    'single.currentSame': 'Bez zmian od wniosku ({status})',
    'single.currentChanged':
      'ZMIENIONY od wniosku ({status}); zatwierdzenie zostanie odrzucone',
    'single.currentMissing': 'Dokument już nie istnieje',

    'decide.title': 'Twoja decyzja',
    'decide.approve': 'Zatwierdź',
    'decide.reject': 'Odrzuć',
    'decide.reason': 'Uzasadnienie (wymagane, zapisywane z decyzją)',
    'decide.asLabel': 'Decyduje',
    'decide.asHuman': 'Człowiek',
    'decide.signedInName': 'zalogowano jako {name}',
    'decide.nameLooksLikeId':
      '„{name}” wygląda jak identyfikator agenta lub pełnomocnika, ale ta decyzja zapisuje człowieka o nazwie „{name}”. Aby decydować w czyimś imieniu, wybierz Pełnomocnik.',
    'decide.asDelegate': 'Pełnomocnik',
    'decide.delegateId': 'Identyfikator pełnomocnika',
    'decide.delegateIdHelp':
      'Kto decyduje, np. pacioli-lead. Zapisywany jako identyfikator zatwierdzającego.',
    'decide.authority': 'Z czyjego upoważnienia',
    'decide.authorityHelp':
      'Zapisywane na początku uzasadnienia, np. „stałe upoważnienie człowieka z 2026-11-26”.',
    'decide.needDelegateId': 'Podaj identyfikator pełnomocnika.',
    'decide.needAuthority':
      'Podaj, z czyjego upoważnienia decyduje pełnomocnik.',
    'decide.confirmAs': 'Jako {label}',
    'approverKind.human': 'Człowiek',
    'approverKind.delegate': 'Pełnomocnik',
    'approverKind.system': 'Pacioli',
    'decision.label': '{kind}: {id}',
    'decide.needReason': 'Podaj uzasadnienie.',
    'decide.needName':
      'Przy logowaniu nie podano imienia i nazwiska do zapisania. Wyloguj się i zaloguj ponownie, podając je, albo wybierz Pełnomocnik.',
    'decide.incomplete': 'Tej decyzji czegoś brakuje. Sprawdź pola powyżej.',
    'decide.blocked': 'Zatwierdzenie nie jest dostępne:',
    // task os1: the stop of an approval's or a batch's page, 2+ reasons.
    'stop.titleSingle': 'Ten wniosek nie może przejść dalej z tych powodów:',
    'stop.titleBatch': 'Ten pakiet nie może przejść dalej z tych powodów:',
    // task os1 (S3-1): DecidePanel's line when the page's stop says why.
    'decide.blockedAbove': 'Zatwierdzenie nie jest dostępne.',
    'decide.blockedAboveLink': 'Zobacz powody na górze strony',
    'decide.confirmTitle': 'Potwierdź: {decision} {id}?',
    'decide.confirmBatch': '{documents}. Razem Wn {debit}, razem Ma {credit}.',
    'decide.confirmSingle': '{schemaName} {name}.',
    'decide.confirmReason': 'Uzasadnienie: {reason}',
    'decide.confirmApprove': 'Tak, zatwierdź',
    'decide.confirmReject': 'Tak, odrzuć',
    'decide.cancel': 'Wróć',
    'decide.sending': 'Wysyłanie…',
    'decide.recorded': 'Zapisano: {decision}, {who} ({kind}).',
    'decide.replayed': 'To już zostało rozstrzygnięte; nic się nie zmieniło.',
    'decide.refused': 'Serwer odrzucił decyzję: {message}',
    'decide.already.title': 'Już zdecydowano',
    'decide.already.rejectedOnYou': 'Już odrzucone przez Ciebie {date} o {when}, na innym ekranie. Decyzje są ostateczne.',
    'decide.already.rejectedYou': 'Już odrzucone przez Ciebie o {when}, na innym ekranie. Decyzje są ostateczne.',
    'decide.already.approvedOnYou': 'Już zatwierdzone przez Ciebie {date} o {when}, na innym ekranie. Decyzje są ostateczne.',
    'decide.already.approvedYou': 'Już zatwierdzone przez Ciebie o {when}, na innym ekranie. Decyzje są ostateczne.',
    'decide.already.show': 'Pokaż decyzję',
    'decide.already.askAgent': 'Jeśli dokument trzeba rozważyć ponownie, poproś agenta o nowy wniosek o zatwierdzenie.',
    'decide.already.rejectedOn': 'Już odrzucone przez: {name}, {date} o {when}, na innym ekranie. Decyzje są ostateczne.',
    'decide.already.rejected': 'Już odrzucone przez: {name}, o {when}, na innym ekranie. Decyzje są ostateczne.',
    'decide.already.approvedOn': 'Już zatwierdzone przez: {name}, {date} o {when}, na innym ekranie. Decyzje są ostateczne.',
    'decide.already.approved': 'Już zatwierdzone przez: {name}, o {when}, na innym ekranie. Decyzje są ostateczne.',
    'decide.already': 'Już rozstrzygnięte; nie można tu rozstrzygnąć ponownie.',
    'decide.notPending':
      'Status tego wniosku: {status}; rozstrzygnąć można tylko oczekujący wniosek.',

    'review.documents': 'Dokumenty',
    'openingBeside.title':
      'Istnieje już inny bilans otwarcia',
    'openingBeside.stockTitle':
      'Zapasy otwarcia mogą być policzone dwa razy',
    'openingBeside.others':
      'Oprócz tego zapisu: {entries}.',
    'openingBeside.posted':
      '{name} z {date} (zaksięgowany)',
    'openingBeside.draft':
      '{name} z {date} (szkic)',
    'openingBeside.none':
      'Żadne konto nie występuje w obu zapisach.',
    'openingBeside.both':
      'W obu zapisach. Sprawdź, czy to samo saldo nie jest wpisane dwa razy:',
    'openingBeside.row':
      '{account}: tutaj {here}, w {entry} {there}',
    'openingBeside.debit':
      '{amount} po stronie Wn',
    'openingBeside.credit':
      '{amount} po stronie Ma',
    'openingBeside.stockInBoth':
      '{entries} też zawiera zapasy. Jeśli to te same zapasy, zostaną policzone dwa razy.',
    'openingBeside.stockReceived':
      'Zapasy o wartości {value} są w bilansie otwarcia, a przyjęto je też na magazyn według pozycji ({receipts}), więc mogą być policzone dwa razy.',
    'openingBeside.step':
      'Jeśli to to samo saldo, nie zatwierdzaj: poproś osobę, która to przesłała, o poprawienie.',
    'review.memberAgreement.from':
      'Ta sprzedaż liczy się jako transakcja z członkami na podstawie pisemnej umowy: {party}, od {began}.',
    'review.memberAgreement.fromTo':
      'Ta sprzedaż liczy się jako transakcja z członkami na podstawie pisemnej umowy: {party}, od {began} do {ended}.',
    'review.memberAgreement.missing':
      'Brak zapisanej pisemnej umowy na {date}: {party}',
    'review.memberAgreement.missingIn':
      '{name}: brak zapisanej pisemnej umowy na {date}: {party}',
    'review.memberAgreement.nothing':
      'Właściciel zapisał, że w {year} nie ma nic na piśmie, więc liczy się to jako transakcja z innymi: {party}',
    'review.memberAgreement.nothingFor':
      '{name}: właściciel zapisał, że w {year} nie ma nic na piśmie, więc liczy się to jako transakcja z innymi: {party}',
    'review.memberAgreement.incomeFrom':
      'Ten przychód liczy się jako transakcja z członkami na podstawie pisemnej umowy: {party}, od {began}.',
    'review.memberAgreement.incomeFromTo':
      'Ten przychód liczy się jako transakcja z członkami na podstawie pisemnej umowy: {party}, od {began} do {ended}.',
    'review.memberAgreement.nobody':
      'Ten przychód oznaczono jako dla członków, ale zapis nie wskazuje żadnego członka',
    'review.memberAgreement.nobodyIn':
      '{name}: przychód oznaczono jako dla członków, ale zapis nie wskazuje żadnego członka',
    'review.memberAgreement.nobodyThen':
      'Po zaksięgowaniu właściciel wskazuje członka albo oznacza przychód jako działalność z innymi. Do tego czasu dochodu roku nie można podzielić.',
    'review.memberAgreement.several':
      'Ten przychód oznaczono jako dla członków, ale zapis dotyczy kilku kontrahentów: {party}',
    'review.memberAgreement.severalIn':
      '{name}: przychód oznaczono jako dla członków, ale zapis dotyczy kilku kontrahentów: {party}',
    'review.memberAgreement.severalThen':
      'Nie wszyscy są członkami z pisemną umową zapisaną na ten dzień, więc Pacioli nie wie, czyja jest która część. Nie zatwierdzaj tego w tej postaci: poproś agenta o osobny zapis dla każdego kontrahenta. Po zaksięgowaniu dochodu roku nie można podzielić, dopóki zapis nie zostanie anulowany i wprowadzony ponownie w ten sposób albo właściciel nie oznaczy przychodu jako działalności z innymi.',
    'review.memberAgreement.returned':
      'Ta korekta dotyczy {original} z {date} i liczy się tak jak tamta sprzedaż.',
    'review.memberAgreement.rule':
      'Transakcje z członkami liczą się tylko na podstawie pisemnej umowy z członkiem (ustawa o spółdzielniach, art. 4).',
    'review.caNotOverThreshold.title':
      'Rozliczenie przez nabywcę przy kwocie do 10 000 SGD',
    'review.caNotOverThreshold.factOption':
      'Wiersze SRCA-S wynoszą {value} SGD przed GST. Przy tej kwocie rozliczenie przez nabywcę stosuje się tylko wtedy, gdy sprzedawca obejmuje nim tego klienta bez względu na wartość w ramach opcji IRAS, na podstawie pisemnej umowy, którą strony wspólnie zgłosiły Comptrollerowi GST w IRAS, i przy spełnieniu corocznych warunków; w przeciwnym razie te towary podlegają stawce podstawowej (SR).',
    'review.caNotOverThreshold.step':
      'Jeśli nie ma takiej umowy, zapytaj księgowego przed zatwierdzeniem.',
    'review.posts': 'Co trafia do księgi',
    'review.verification': 'Weryfikacja',
    'review.verificationHint': 'Co wiąże ten wniosek z tym, co podpisano: skróty, podpisy i kontrole.',
    'review.showEveryLine': 'Pokaż wszystkie pozycje',
    'review.hideEveryLine': 'Ukryj wszystkie pozycje',
    'review.showLines': 'Pokaż pozycje',
    'review.hideLines': 'Ukryj pozycje',
    'decide.decidingAs': 'Decydujesz jako {name}',
    'decide.forSomeoneElse': 'Decydujesz za kogoś innego?',
    'decide.forMyself': 'Decyduj we własnym imieniu',
    'decide.quickLabel': 'Wybierz powód albo wpisz własny',
    'decide.quick.checked': 'Sprawdzone z dokumentami źródłowymi',
    'decide.quick.bank': 'Zgodne z wyciągiem bankowym',
    'decide.quick.keep': 'Zachowaj ten dokument: nie powinien być anulowany',
    'decide.needRejectReason': 'Napisz własnymi słowami, dlaczego odrzucasz.',
    'decide.approveCancel': 'Zatwierdź anulowanie',
    'decide.keepDocument': 'Zachowaj ten dokument',
    'decide.confirmApproveCancel': 'Tak, anuluj',
    'decide.confirmKeep': 'Tak, zachowaj ten dokument',
    'after.approvedByYou': 'Zatwierdzone przez Ciebie, {at}',
    'after.rejectedByYou': 'Odrzucone przez Ciebie, {at}',
    'after.approvedBy': 'Zatwierdził(a) {who}, {at}',
    'after.rejectedBy': 'Odrzucił(a) {who}, {at}',
    'after.agentNext': 'Twój agent zaksięguje to teraz',
    'after.agentCancelNext': 'Twój agent anuluje to teraz',
    'after.postedOne': 'Zaksięgowano',
    'after.cancelledOne': 'Anulowano',
    'after.next': 'Dalej: {what}',
    'after.caughtUp': 'Wszystko załatwione',
    'settles.title': 'Co rozlicza ta płatność',
    'distChecks.title': 'Dla Twojego doradcy podatkowego',
    'distChecks.intro': 'Sprawdzone, gdy prośbę o tę wypłatę złożono. Nie wstrzymują zatwierdzenia i nie są częścią tego, co podpisujesz: czyta je Twój doradca podatkowy.',
    'distChecks.name.proportion': 'Proporcjonalnie do udziałów',
    'distChecks.name.wages': 'Wynagrodzenie udziałowca',
    'distChecks.name.aaa': 'Rachunek skumulowanych korekt (AAA)',
    'distChecks.status.listed': 'Do sprawdzenia',
    'distChecks.status.clear': 'W porządku',
    'distChecks.status.unknown': 'Nie da się ustalić',
    'distChecks.proportion.listed': 'Po tej wypłacie wypłaty w roku obrotowym od {from} do {to} nie odpowiadają posiadanym udziałom: różnica przekracza 1 punkt procentowy. Spółka S ma jeden rodzaj udziałów, więc jej wypłaty powinny odpowiadać udziałom.',
    'distChecks.proportion.clear': 'Po tej wypłacie wypłaty w roku obrotowym od {from} do {to} odpowiadają posiadanym udziałom, z różnicą do 1 punktu procentowego.',
    'distChecks.proportion.unattributed': '{amount} z tegorocznych wypłat nie wskazuje żadnego udziałowca i nie jest tu liczone (tylko w wierszu 16d Schedule K). Wskazanie udziałowca w zapisie sprawia, że zostanie policzone.',
    'distChecks.proportion.distributions': 'Wypłaty, z tą włącznie',
    'distChecks.proportion.ofDistributions': 'Udział w wypłatach',
    'distChecks.proportion.ofShares': 'Udział w udziałach (wg dni posiadania)',
    'distChecks.proportion.difference': 'Różnica',
    'distChecks.proportion.points': '{points} p.p.',
    'distChecks.wages.noPayroll': 'W {year} nie wypłacono wynagrodzeń: w księgach nie ma żadnej listy płac. Jeśli {party} pracuje w firmie, część tej wypłaty może musieć być wynagrodzeniem.',
    'distChecks.wages.none': '{party} (kod płacowy {code}) nie otrzymał(a) wynagrodzenia w {year} (W-2, pole 1). Jeśli pracuje w firmie, część tej wypłaty może musieć być wynagrodzeniem.',
    'distChecks.wages.paid': '{party} (kod płacowy {code}) otrzymał(a) {wages} wynagrodzenia w {year} (W-2, pole 1). Czy to rozsądna płaca za tę pracę, ocenia Twój doradca podatkowy.',
    'distChecks.wages.unread': '{party} (kod płacowy {code}): z list płac nie da się odczytać wynagrodzenia W-2 za {year}.',
    'distChecks.wages.caution': 'Wypłaty dla udziałowca pracującego jako członek kierownictwa trzeba traktować jako wynagrodzenie w zakresie, w jakim są rozsądną zapłatą za pracę.',
    'distChecks.aaa.listed': 'AAA za rok obrotowy od {from} wynosi {aaa} przed tą wypłatą (rok do tej pory); ta wypłata przekracza go o {beyond}. Reszta pochodzi z zysków zatrzymanych, jeśli są (dywidenda), albo obniża podstawę udziałów.',
    'distChecks.aaa.clear': 'AAA za rok obrotowy od {from} wynosi {aaa} przed tą wypłatą (rok do tej pory) i {after} po niej: ta wypłata go nie przekracza.',
    'distChecks.aaa.noOpening': 'Nie podano AAA na początek roku obrotowego od {from}, więc nie da się ustalić, czy ta wypłata go przekracza. Właściciel podaje je na karcie spółki S w Ustawieniach.',
    'distChecks.aaa.unknown': 'Z ksiąg nie da się jeszcze ustalić, czy ta wypłata przekracza AAA za rok obrotowy od {from}.',
    'distChecks.source.proportion': 'IRC §1361(b)(1)(D): jeden rodzaj udziałów',
    'distChecks.source.wages': 'Instrukcja formularza 1120-S, wiersz 7',
    'distChecks.source.aaa': 'Formularz 1120-S, załącznik M-2, kolumna (a)',
    'distChecks.sourceLabel': 'Podstawa: {source}',
    'settles.now': 'Do zapłaty teraz',
    'settles.this': 'Ta płatność',
    'settles.after': 'Do zapłaty potem',
    'settles.over': 'Płaci o {amount} więcej, niż wynosi dług',
    'settles.notOwed': 'niezaksięgowana',
    'cancel.danger': 'Zatwierdzenie anuluje {name}. Jej księgowania zostaną odwrócone i nie da się jej użyć ponownie.',
    'cancel.cancelled': 'Anulowana',
    'cancel.replacement': 'Zastępująca',
    'cancel.noReplacement': 'Do tego wniosku nie dołączono dokumentu zastępującego.',
    'cancel.replacementGone': 'Ten dokument już nie istnieje.',
    'batch.actionTill': 'Zatwierdzenie księguje każdy dokument poniżej, każdy dokładnie tak, jak zapisano go przy kasie.',
    'cancel.toCancel': 'Do anulowania',
    'cancel.kept': 'Zachowana',
    'status.cancelled': 'Anulowana',
    'action.cancelRequest': 'Wniosek o anulowanie',
    'after.keptByYou': 'Faktura zachowana przez Ciebie, {at} (anulowanie odrzucone)',
    'after.keptBy': 'Faktura zachowana przez: {who}, {at} (anulowanie odrzucone)',
    'after.agentConfirmNext': 'Twój agent potwierdzi teraz zamówienie',
    'after.confirmedOne': 'Potwierdzono',
    'after.nextCancel': 'Dalej: anulowanie {what}',
    'settles.stillOwed': 'Nadal do zapłaty',
    'decide.needKeepReason': 'Napisz własnymi słowami, dlaczego zachowujesz ten dokument.',
    'decide.keepReasonOnApprove': 'Ten powód dotyczy zachowania tego dokumentu.',
    'decision.title': 'Decyzja',
    'decision.approve': 'Zatwierdzone',
    'decision.reject': 'Odrzucone',
    'decision.by': '{decision}: {who} ({kind}), {at}',
    'decision.reason': 'Uzasadnienie: {reason}',
    'decision.signatureValid': 'Podpis prawidłowy',
    'decision.signatureInvalid':
      'PODPIS NIEPRAWIDŁOWY: ta decyzja nie została podjęta przez interfejs zatwierdzającego.',
    'decision.signatureUnknown': 'Podpisu nie sprawdzono',
    'decision.signatureEarlierKey':
      'Decyzja podjęta wcześniejszym kluczem zatwierdzającego, wymienionym od tego czasu: Pacioli nie może sprawdzić tego podpisu dzisiejszym kluczem.',
    'decision.signatureNoKey':
      'Przy tej decyzji nie zapisano klucza zatwierdzającego, a dzisiejszy klucz jej nie potwierdza: Pacioli nie może sprawdzić tego podpisu.',
    'decision.approveAgain':
      'W obecnej postaci nie zostanie zaksięgowane: poproś ponownie o zatwierdzenie i zatwierdź nowe żądanie.',
    'decision.approveAgainAgent':
      'W obecnej postaci nie zostanie zaksięgowane: poproś agenta, aby ponownie poprosił o zatwierdzenie, a potem zatwierdź nowe żądanie.',
    'decision.approveAgainTill':
      'W obecnej postaci nie zostanie zaksięgowane: ponownie poproś o zatwierdzenie na stronie zmiany, a potem zatwierdź nowy pakiet. Jego zmiana:',
    'decision.approveAgainNewer':
      'W obecnej postaci nie zostanie zaksięgowane: poproś ponownie o zatwierdzenie, a potem zatwierdź zamiast tego {id}.',
    'decision.approveAgainAgentNewer':
      'W obecnej postaci nie zostanie zaksięgowane: poproś agenta, aby ponownie poprosił o zatwierdzenie, a potem zatwierdź zamiast tego {id}.',
    'decision.approveAgainTillNewer':
      'W obecnej postaci nie zostanie zaksięgowane: ponownie poproś o zatwierdzenie na stronie zmiany, a potem zatwierdź zamiast tego {id}. Jego zmiana:',
    'decision.posted': 'Zaksięgowano {at}, {by}',

    'block.integrity': 'pakiet nie przechodzi kontroli integralności',
    'block.invalid': 'zapis jest nieprawidłowy',
    'block.notCurrent': 'dokumenty zmieniły się od wniosku',
    'block.unbalancedDocs': 'niektóre dokumenty się nie bilansują',
    'block.unbalancedDoc': 'dokument się nie bilansuje',
    'block.snapshot': 'zapisana treść nie zgadza się ze swoim skrótem',
    'block.stale': 'dokument zmienił się od wniosku',
    'block.pricingDrift':
      'cennik lub wykorzystanie punktów lojalnościowych zmieniły się od prośby',
    'block.closingStale': 'zamknięcie roku jest nieaktualne',
    'block.vatWrongSide': 'Wiersz ma szablon podatku drugiej strony (opisane powyżej).',
    'vatSide.sales': 'Podatek w wierszu {line} to {tax}, szablon zakupowy (VAT naliczony, 1331). Faktura sprzedaży wymaga {takes}.',
    'vatSide.salesNoVat': 'Podatek w wierszu {line} to {tax}, szablon zakupowy. Faktura sprzedaży wymaga {takes}.',
    'vatSide.purchase': 'Podatek w wierszu {line} to {tax}, szablon sprzedażowy (VAT należny, 33311). Faktura zakupu wymaga {takes}.',
    'vatSide.purchaseNoVat': 'Podatek w wierszu {line} to {tax}, szablon sprzedażowy. Faktura zakupu wymaga {takes}.',
    'vatSide.purchaseOwnVat': 'Podatek w wierszu {line}, {tax}, księguje się na {account}, koncie VAT należnego. Deklaracja VAT pominęłaby wtedy ten VAT w polu [24]. Użyj: {takes}.',
    'vatSide.salesOwnVat': 'Podatek w wierszu {line}, {tax}, księguje się na {account}, koncie VAT naliczonego. Deklaracja VAT pominęłaby wtedy tę sprzedaż. Użyj: {takes}.',
    'vatSide.purchaseOwnGst': 'Podatek w wierszu {line}, {tax}, księguje się na {account}, koncie GST od sprzedaży. Deklaracja GST byłaby wtedy błędna. Użyj: {takes}.',
    'vatSide.salesOwnGst': 'Podatek w wierszu {line}, {tax}, księguje się na {account}, koncie GST od zakupów. Deklaracja GST byłaby wtedy błędna. Użyj: {takes}.',
    'vatSide.purchaseCode': 'Podatek w wierszu {line}, {tax}, to kod sprzedażowy. Przy zakupie użyj: {takes}.',
    'vatSide.salesCode': 'Podatek w wierszu {line}, {tax}, to kod zakupowy. Przy sprzedaży użyj: {takes}.',
    'vatSide.purchaseOrder': 'Podatek w wierszu {line}, {tax}, jest dla sprzedaży, a to jest zamówienie zakupu. Użyj: {takes}.',
    'vatSide.salesOrder': 'Podatek w wierszu {line}, {tax}, jest dla zakupów, a to jest zamówienie sprzedaży. Użyj: {takes}.',
    'vatSide.oneOf': 'jeden z szablonów {list}',
    'vatSide.wayOutPick': 'Odrzuć ją, a agent przygotuje ją ponownie z właściwym szablonem.',
    'vatSide.wayOutApprovedPick': 'Zatwierdzono ją, zanim Pacioli sprawdzał stronę szablonu, więc nie można jej użyć. Poproś agenta o zmianę wiersza {line} na właściwy szablon i ponowną prośbę o zatwierdzenie; to zatwierdzenie będzie wtedy oznaczone „Zmienione od wniosku”.',
    'vatSide.wayOutTill': 'Odrzuć ją i poproś agenta o poprawienie podatku pozycji {item}. Potem odrzuć tę sprzedaż w kasie i nabij ją ponownie w następnej sesji: ten sam dzień, kwota i sposób płatności.',
    'vatSide.wayOutTillApproved': 'Zatwierdzono ją, zanim Pacioli sprawdzał stronę szablonu, więc nie można jej zaksięgować.',
    'vatSide.customerReturn': 'Jeśli to faktura wystawiona przez klienta za zwrócony towar, nie zapisuj jej jako faktury zakupu. Wystaw fakturę korygującą do sprzedaży. Jeśli e-fakturę tej sprzedaży wystawił Pacioli, najpierw zapytaj księgowego: korekta wystawiłaby kolejną e-fakturę.',
    'vatSide.wayOut': 'Odrzuć ją, a agent przygotuje ją ponownie z {takes}.',
    'vatSide.wayOutApproved': 'Zatwierdzono ją, zanim Pacioli sprawdzał stronę szablonu VAT, więc nie można jej zaksięgować. Poproś agenta o zmianę wiersza {line} na {takes} i ponowną prośbę o zatwierdzenie; to zatwierdzenie będzie wtedy oznaczone „Zmienione od wniosku”.',
    'vatSide.cantPost': 'W tej postaci nie można jej zaksięgować (opisane powyżej).',

    // Read-only views (WP5)
    'nav.home': 'Start',
    'nav.approvals': 'Zatwierdzenia',
    'nav.trialBalance': 'Zestawienie obrotów i sald',
    'nav.profitAndLoss': 'Rachunek zysków i strat',
    'nav.balanceSheet': 'Bilans',
    'nav.generalLedger': 'Księga główna',
    'csv.download': 'Pobierz CSV',
    'csv.empty': 'Serwer nie przysłał pliku CSV.',
    'pl.title': 'Rachunek zysków i strat',
    'pl.account': 'Konto',
    'pl.total': 'Razem',
    'pl.compareTotal': 'Razem (porównanie)',
    'pl.compareColumn': 'Porównanie {label}',
    'pl.periodicity': 'Okresy',
    'pl.periodicity.monthly': 'Miesięcznie',
    'pl.periodicity.quarterly': 'Kwartalnie',
    'pl.periodicity.yearly': 'Rocznie',
    'pl.compare': 'Porównaj z',
    'pl.compare.none': 'Bez porównania',
    'pl.compare.previousPeriod': 'Poprzedni okres',
    'pl.compare.previousYear': 'Poprzedni rok',
    'pl.compareRange': 'Porównanie: od {from} do {to}.',
    'cmp.firstYearBefore': 'Rok wcześniejszy to pierwszy rok obrotowy, {start} – {end}: {length}, a nie 12 miesięcy, więc obie kolumny obejmują okresy różnej długości.',
    'cmp.noEarlierYear': 'W tych księgach nie ma wcześniejszego roku do porównania.',
    'cmp.monthsAndDays': '{months} i {days}',
    'cmp.months.one': '{count} miesiąc',
    'cmp.months.few': '{count} miesiące',
    'cmp.months.many': '{count} miesięcy',
    'cmp.months.other': '{count} miesiąca',
    'cmp.days.one': '{count} dzień',
    'cmp.days.few': '{count} dni',
    'cmp.days.many': '{count} dni',
    'cmp.days.other': '{count} dnia',
    'pl.range': 'Od {from} do {to}',
    'pl.compareGroup': 'Porównanie: od {from} do {to}',
    'pl.totalIncome': 'Przychody razem',
    'pl.totalExpense': 'Koszty razem',
    'pl.netProfit': 'Wynik netto',
    'bs.title': 'Bilans',
    'bs.date': 'Na dzień',
    'bs.compare': 'Porównaj z',
    'bs.compare.none': 'Bez porównania',
    'bs.compare.previousPeriodEnd': 'Koniec poprzedniego okresu',
    'bs.compare.sameDateLastYear': 'Ten sam dzień rok wcześniej',
    'bs.compare.date': 'Wybrany dzień…',
    'bs.compareDate': 'Dzień porównania',
    'bs.equityOut.title': 'Kapitał liczony poza kapitałem własnym na ten dzień: {count}',
    'bs.equityOut.underLiabilities': 'w Zobowiązaniach',
    'bs.equityOut.underAssets': 'w Aktywach',
    'bs.equityOut.countDebt': 'jako dług',
    'bs.equityOut.countAssets': 'jako pomniejszenie aktywów',
    'bs.equityOut.countBoth': 'jako dług lub pomniejszenie aktywów',
    'bs.equityOut.way': 'Z nazwy to kapitał własny, ale ten bilans liczy je {counting}. Nic nie zostało zaksięgowane błędnie. Księgowy przenosi każde saldo poleceniem księgowania na konto kapitału własnego; agent może je przygotować do zatwierdzenia. Potem stare konto można wyłączyć.',
    'bs.equityOut.wayNoGroupOwner': 'Z nazwy to kapitał własny, ale ten bilans liczy je {counting}. Plan kont nie ma jeszcze grupy Kapitał własny: najpierw ją dodaj, potem księgowy przeniesie każde saldo poleceniem księgowania.',
    'bs.equityOut.wayNoGroupApprover': 'Z nazwy to kapitał własny, ale ten bilans liczy je {counting}. Plan kont nie ma jeszcze grupy Kapitał własny: najpierw dodaje ją właściciel, potem księgowy przenosi każde saldo poleceniem księgowania.',
    'bs.equityOut.addButton': 'Dodaj grupę Kapitał własny…',
    'bs.equityOut.reason': 'Grupa Kapitał własny dodana z bilansu',
    'bs.equityOut.added': 'Dodano grupę Kapitał własny {group}. Nic nie zostało przeniesione.',
    'bs.equityOut.alreadyThere': 'Grupa Kapitał własny już istniała.',
    'bs.equityOut.movedSince': '{account} liczone poza kapitałem własnym na ten dzień ({balance}); saldo zostało od tego czasu przeniesione.',
    'bs.equityOut.dialogTitle': 'Dodaj grupę Kapitał własny',
    'bs.equityOut.dialogWhat': 'To na stałe dodaje do planu kont:',
    'bs.equityOut.dialogNothingMoves': 'Nic nie jest przenoszone ani księgowane. Istniejące konta zostają na swoim miejscu.',
    'bs.equityOut.dialogNext': 'Następnie księgowy przenosi każde saldo poleceniem księgowania na jedno z tych kont.',
    'bs.equityOut.addSend': 'Dodaj grupę Kapitał własny',
    'bs.balanced': 'Bilansuje się: aktywa {assets} = pasywa {both}.',
    'bs.unbalanced': 'Nie bilansuje się: aktywa {assets}, pasywa {both}.',
    'bs.compareUnbalanced': 'Porównanie na dzień {date} się nie bilansuje.',
    'bs.asAt': 'Na dzień {date}, okres od {start}.',
    'bs.compareAsAt': 'w porównaniu z {date}',
    'bs.balance': 'Saldo na {date}',
    'bs.asset': 'Aktywa',
    'bs.liability': 'Zobowiązania',
    'bs.equity': 'Kapitał własny',
    'bs.totalAsset': 'Aktywa razem',
    'bs.totalLiability': 'Zobowiązania razem',
    'bs.totalEquity': 'Kapitał własny razem',
    'bs.totalLiabilityAndEquity': 'Pasywa razem',
    'bs.profitBroughtForward': 'Zysk z lat ubiegłych',
    'bs.profitForPeriod': 'Zysk okresu',
    'chart.empty': 'W tym roku nic jeszcze nie zaksięgowano.',
    'chart.emptyNext':
      'Poproś agenta o zapisanie faktur sprzedaży i zakupu; pojawią się tutaj, gdy je zatwierdzisz.',
    'chart.emptyLink': 'Otwórz Zatwierdzenia',
    'chart.range':
      'Od {from} do {to}, w {currency}. Z rachunku zysków i strat oraz ksiąg kont bankowych.',
    'chart.range.owner': 'Od {from} do {to}, w {currency}. Z twoich ksiąg.',
    'chart.notStarted': 'Rok obrotowy jeszcze się nie zaczął.',
    'chart.incomeExpense': 'Przychody i koszty według miesięcy',
    'chart.legend': 'Legenda',
    'chart.income': 'Przychody',
    'chart.expense': 'Koszty',
    'chart.expenseHatched': 'Koszty (kreskowane)',
    'chart.figures': 'Pokaż liczby',
    'chart.month': 'Miesiąc',
    'chart.netByMonth': 'Wynik netto według miesięcy',
    'chart.netHint': 'Nad linią: zysk. Pod linią, na czerwono: strata.',
    'chart.net': 'Wynik netto',
    'chart.cashByMonth': 'Środki na kontach bankowych na koniec miesiąca',
    'chart.cashHint':
      'Wszystkie powyższe konta bankowe łącznie, w walucie firmy.',
    'chart.noBank': 'Żadne konto bankowe nie jest jeszcze używane.',
    'chart.bankFailed':
      'Nie udało się odczytać kont bankowych (zobacz powyżej).',
    'chart.cash': 'Środki',
    'chart.monthEnd': 'Koniec miesiąca',
    'chart.total': 'Razem',
    'gl.title': 'Księga główna',
    'gl.documentType': 'Rodzaj dokumentu',
    'gl.anyType': 'Dowolny',
    'gl.document': 'Dokument',
    'gl.emptyFiltered': 'Nic od {from} do {to} nie pasuje do filtrów',
    'gl.emptyFilteredHelp': 'Wyczyść filtry albo wybierz inny okres.',
    'gl.clear': 'Wyczyść filtry',
    'gl.opening': 'Saldo początkowe',
    'gl.closing': 'Saldo końcowe',
    'gl.totals': 'W okresie',
    'gl.debitCredit': 'Wn {debit}, Ma {credit}',
    'gl.broughtForward': 'Z przeniesienia',
    'gl.carriedForward': 'Do przeniesienia',
    'gl.previous': 'Poprzednia strona',
    'gl.next': 'Następna strona',
    'gl.shown': 'Zapisy od {first} do {last} z {count}',
    'filters.toggle': 'Filtry',
    // Task ls1 (issue 148): the lists' search box.
    'search.approvals.label':
      'Numer dokumentu, kontrahent lub wniosek',
    'search.quotes.label': 'Numer oferty lub klient',
    'search.orders.label': 'Numer zamówienia, klient lub dostawca',
    'search.empty': 'Nic nie pasuje do „{text}”.',
    'search.emptyHelp':
      'Wpisz część nazwy lub numeru. Wielkość liter i znaki diakrytyczne nie mają znaczenia.',
    'search.clear': 'Wyczyść wyszukiwanie',
    'filters.set.one': 'Ustawiono {count} filtr',
    'filters.set.few': 'Ustawiono {count} filtry',
    'filters.set.many': 'Ustawiono {count} filtrów',
    'filters.set.other': 'Ustawiono {count} filtra',
    'pager.label': 'Strony',
    'pager.range': '{first}–{last} z {total}',
    'pager.shown': 'Pokazano {first}–{last}',
    'state.loaded': 'Wczytano',
    'state.notLoaded': 'Nie wczytano',
    'state.failed': 'Nie udało się wczytać. Nic nie zostało zmienione.',
    'report.emptyPeriod': 'Nic nie zaksięgowano od {from} do {to}',
    'report.emptyPeriodHelp': 'Wybierz inny okres.',
    'pl.emptyPeriod': 'Brak przychodów i kosztów od {from} do {to}',
    'gl.count.one': '{count} zapis',
    'gl.count.few': '{count} zapisy',
    'gl.count.many': '{count} zapisów',
    'gl.count.other': '{count} zapisu',
    'gl.balanceHint': 'Wybierz konto lub grupę kont, aby zobaczyć saldo narastająco.',
    'ledger.toTrialBalance': 'Otwórz zestawienie obrotów i sald',
    'gl.accountUnknown':
      'Nie ma konta o nazwie ani numerze {account}: wybierz je z listy lub podaj numer.',
    'budgets.totalsFor': 'Sumy za {range}.',
    'projects.unknown': 'Żaden projekt nie ma tej nazwy: usuń go albo dodaj inny.',
    'settingsRow.change': 'Zmień',
    'settingsRow.changeLabel': 'Zmień: {label}',
    'settingsRow.save': 'Zapisz',
    'settingsRow.cancel': 'Anuluj',
    'settingsRow.saved': 'Zapisano.',
    'settingsRow.notSaved': 'Nie zapisano',
    'settingsRow.busy': 'Najpierw zapisz lub anuluj tę zmianę.',
    'settingsRow.agent': 'Ustawia Twój agent',
    'settingsRow.fixed': 'Stałe',
    'settingsRow.open': 'Otwórz',
    'settingsRow.openLabel': 'Otwórz: {label}',
    // task set3 (issue 142): Settings' groups and the agent's read-only rows.
    'settings.second.short':
      'Czy wersję roboczą utworzoną na stronach zatwierdzania musi zatwierdzić ktoś inny.',
    'settings.second.same':
      'To już jest obecne ustawienie: wybierz drugie albo Anuluj.',
    'settings.second.onChoice': 'Włączone: zatwierdza ktoś inny',
    'settings.second.offChoice':
      'Wyłączone: autor wersji roboczej może ją zatwierdzić',
    'settings.threshold.short':
      'Zamówienia zakupu powyżej tej kwoty czekają na zatwierdzenie przez człowieka.',
    'settings.threshold.noneChoice':
      'Brak: żadne zamówienie nie wymaga zatwierdzenia',
    'settings.threshold.aboveChoice': 'Powyżej kwoty',
    'settings.threshold.zeroHelpRow':
      '0 oznacza, że zatwierdzenia wymaga każde zamówienie o dodatniej sumie.',
    'settings.threshold.same':
      'To już jest obecne ustawienie: zmień je albo Anuluj.',
    'settings.zone.short':
      'Godziny na tych stronach są pokazywane w tej strefie.',
    'settings.orgType.short': 'Decyduje o planie kont i sprawozdaniach firmy.',
    'settings.orgType.short.owner': 'Od niego zależą twoje księgi, formularze i podatki.',
    'settings.household.what':
      'Decyduje, jaką księgę Pacioli prowadzi dla działalności domowej.',
    'settings.household.value': '{status}, od {date}',
    'settings.household.unset': 'Jeszcze nie ustawiono',
    'settings.cit.title': 'Wybory do zeznania CIT',
    'settings.cit.what':
      'Zapisane na stronie zeznania CIT: konta wyłączone lub ograniczone i stawka na każdy rok.',
    'settings.cit.open': 'Zeznanie CIT',
    'settings.cit.rate': '{year}: stawka {rate}%',
    'settings.who.title': 'Kto zatwierdza',
    'settings.who.onlyYou': 'Tylko Ty ({name})',
    'settings.who.owner': 'właściciel',
    'settings.lock.title': 'Księgi zamknięte do',
    'settings.lock.none': 'Jeszcze nie zamknięte',
    'settings.lock.open': 'Koniec miesiąca',
    'settings.lock.what':
      'Nic z datą w tym dniu lub wcześniej nie zostanie zaksięgowane.',
    'settings.draftsFor.what':
      'Kto liczy się jako zlecający wersje robocze agenta, na potrzeby reguły drugiego zatwierdzającego.',
    'settings.owners.shareholder': '{party}: {shares} udz. ({percent}%)',
    'settings.owners.noShareholders': 'Nie zapisano jeszcze udziałowców',
    'settings.owners.partner': '{party}: {percent}',
    'settings.owners.partnerSplit': '{party}: {profit} zysku, {loss} strat',
    'settings.owners.noPartners': 'Nie zapisano jeszcze wspólników',
    'settings.owners.charter':
      'Obowiązuje od {date}: {use} nadwyżki dzieli się według korzystania',
    'settings.owners.noCharter': 'Nie zapisano jeszcze statutu',
    'settings.owners.members': 'Członkowie',
    'settings.owners.membersValue': 'Rejestr członków i ich wkładów.',
    'settings.owners.units': 'Lokale i właściciele',
    'settings.owners.unitsValue': 'Rejestr lokali i ich właścicieli.',
    'settings.owners.associationUnset': 'Jeszcze nie wybrano',
    'household.taxStatusChange': 'Zmień',
    'household.taxStatusChangeLabel': 'Zmień status podatkowy w Ustawieniach',
    'credentials.draftsFor.moved':
      'To, dla kogo pracuje agent, ustawisz w Ustawieniach, w części Zatwierdzanie.',
    'credentials.draftsFor.movedLink': 'Otwórz w Ustawieniach',
    'settings.cit.nonDeductible.one': '{count} konto niepotrącalne',
    'settings.cit.nonDeductible.few': '{count} konta niepotrącalne',
    'settings.cit.nonDeductible.many': '{count} kont niepotrącalnych',
    'settings.cit.nonDeductible.other': '{count} konta niepotrącalnego',
    'settings.cit.interest.one': '{count} konto kosztów odsetek',
    'settings.cit.interest.few': '{count} konta kosztów odsetek',
    'settings.cit.interest.many': '{count} kont kosztów odsetek',
    'settings.cit.interest.other': '{count} konta kosztów odsetek',
    'settings.cit.interestIncome.one': '{count} konto przychodów z odsetek',
    'settings.cit.interestIncome.few': '{count} konta przychodów z odsetek',
    'settings.cit.interestIncome.many': '{count} kont przychodów z odsetek',
    'settings.cit.interestIncome.other': '{count} konta przychodów z odsetek',
    'settings.who.value.one': 'Ty ({name}) i {count} imienny zatwierdzający',
    'settings.who.value.few':
      'Ty ({name}) i {count} imiennych zatwierdzających',
    'settings.who.value.many':
      'Ty ({name}) i {count} imiennych zatwierdzających',
    'settings.who.value.other':
      'Ty ({name}) i {count} imiennego zatwierdzającego',
    'settings.group.tax': 'Podatki',
    'settings.group.owners': 'Właściciele i wspólnicy',
    'settings.group.approvals': 'Zatwierdzanie',
    'settings.group.selling': 'Sprzedaż',
    'settings.group.stock': 'Magazyn',
    'settings.group.accounts': 'Konta, na które księguje Pacioli',
    'settings.group.people': 'Twój agent i osoby',
    'settings.agentSet.notSet': 'Nie ustawiono: poproś swojego agenta',
    'settings.agentSet.partPay.title': 'Płatności częściowe',
    'settings.agentSet.partPay.what':
      'Włączone: fakturę można opłacić kilkoma płatnościami. Wyłączone: każda płatność rozlicza całe faktury.',
    'settings.agentSet.terms.title': 'Terminy płatności',
    'settings.agentSet.terms.what':
      'Faktura staje się wymagalna po tylu dniach od daty, chyba że klient lub dostawca ma własny termin.',
    'settings.agentSet.terms.value': 'Sprzedaż: {sales} · Zakupy: {purchase}',
    'settings.agentSet.terms.none': 'płatne w dniu wystawienia',
    'settings.agentSet.terms.noneAtAll':
      'Brak domyślnego terminu; własny termin klienta lub dostawcy nadal obowiązuje',
    'settings.agentSet.numbers.title': 'Numeracja dokumentów',
    'settings.agentSet.numbers.what':
      'Numer, który otrzyma następny dokument każdego rodzaju.',
    'settings.agentSet.numbers.line': '{type}: następny {name}',
    'settings.agentSet.pricing.title': 'Rabaty i ceny',
    'settings.agentSet.pricing.what':
      'Z jakich narzędzi cenowych i rabatowych mogą korzystać faktury.',
    'settings.agentSet.pricing.value':
      'Reguły cenowe: {rules} · Kupony: {coupons} · Rabaty: {discounts}',
    'settings.agentSet.till.title': 'Kasa',
    'settings.agentSet.till.what':
      'Miejsce, w którym kasjerzy przyjmują płatności na miejscu.',
    'settings.agentSet.stock.valuation': 'Wycena zapasów',
    'settings.agentSet.stock.valuationWhat':
      'Jak liczony jest koszt sprzedanych zapasów.',
    'settings.agentSet.stock.fixedWhy':
      'Stała od pierwszego zaksięgowania zapasów: zmiana przeliczyłaby to, co już jest w księgach.',
    'settings.agentSet.stock.fifo': 'Pierwsze weszło, pierwsze wyszło (FIFO)',
    'settings.agentSet.stock.movingAverage': 'Średnia ruchoma',
    'settings.agentSet.stock.location': 'Domyślna lokalizacja',
    'settings.agentSet.stock.locationWhat':
      'Tu trafiają zapasy, gdy dokument nie wskazuje miejsca.',
    'settings.agentSet.stock.accounts': 'Konta magazynowe',
    'settings.agentSet.stock.accountsWhat':
      'Gdzie księgowane są przyjęcia i sprzedaż zapasów.',
    'settings.agentSet.stock.inHand': 'Zapasy: {account}',
    'settings.agentSet.stock.notBilled':
      'Przyjęte, jeszcze bez faktury: {account}',
    'settings.agentSet.stock.cogs': 'Koszt sprzedanych towarów: {account}',
    'settings.agentSet.acc.exchange':
      'Różnice kursowe: zyski, straty, przeszacowanie',
    'settings.agentSet.acc.exchangeWhat':
      'Gdzie księgowane są różnice kursowe.',
    'settings.agentSet.acc.gain': 'Zyski: {account}',
    'settings.agentSet.acc.loss': 'Straty: {account}',
    'settings.agentSet.acc.revaluation': 'Przeszacowanie: {account}',
    'settings.agentSet.acc.discount': 'Rabaty',
    'settings.agentSet.acc.discountWhat':
      'Gdzie księgowane są rabaty z faktur.',
    'settings.agentSet.acc.writeOff': 'Odpisy i zaokrąglenia',
    'settings.agentSet.acc.writeOffWhat':
      'Gdzie księgowane są odpisane niezapłacone kwoty i zaokrąglenia.',
    'settings.agentSet.acc.writeOffLine': 'Odpisy: {account}',
    'settings.agentSet.acc.roundOffLine': 'Zaokrąglenia: {account}',
    'settings.agentSet.acc.payroll': 'Mapowanie listy płac',
    'settings.agentSet.acc.payrollWhat':
      'Jak księgowane są kolumny listy płac.',
    'settings.agentSet.people.agentKey': 'Klucz agenta',
    'settings.agentSet.people.agentKeyValue':
      'Jak Twój agent loguje się do tych ksiąg.',
    'settings.agentSet.people.signIns': 'Loginy',
    'settings.agentSet.people.signInsValue':
      'Imienni zatwierdzający i osoby z wglądem.',
    'settings.agentSet.people.cashiers': 'Kasjerzy',
    'settings.agentSet.terms.days.one': '{count} dzień',
    'settings.agentSet.terms.days.few': '{count} dni',
    'settings.agentSet.terms.days.many': '{count} dni',
    'settings.agentSet.terms.days.other': '{count} dnia',
    'settings.agentSet.till.count.one': '{count} kasa',
    'settings.agentSet.till.count.few': '{count} kasy',
    'settings.agentSet.till.count.many': '{count} kas',
    'settings.agentSet.till.count.other': '{count} kasy',
    // task set3 P3b (Product/UX P3a): card clearing's saved line and value.
    'settings.cardClearing.on':
      'Rozliczanie kart jest włączone dla „{method}”.',
    'settings.cardClearing.fees': 'Jej opłaty księguje się na {fees}.',
    // task set3 P3b (G3 S10e item 3): a foundation's refusals in words.
    'foundation.refused.notOnDay':
      'W dniu {date} firma nie jest fundacją prywatną, więc nie zapisuje się wartości inwestycji na ten dzień.',
    'foundation.refused.from': 'Jest fundacją prywatną od {date}.',
    'foundation.refused.notInYear':
      'W {year} r. firma nie jest fundacją prywatną, więc nie ma kwoty do formularza 990-PF do zapisania.',
    'foundation.refused.noSuchYear':
      'Żaden rok obrotowy firmy nie zaczyna się w {year} r.',
    'foundation.refused.beforeTheForm':
      'Kwoty do formularza 990-PF nie sięgają {year} r.: wybierz późniejszy rok.',
    // task set3 P3: verifier P2 follow-ups.
    'settings.draftsFor.named': 'imienny zatwierdzający ({id})',
    // task set3 P3: card clearing, a change row.
    'settings.cardClearing.short':
      'Sprzedaż kartą czeka na koncie rozliczeniowym, aż wypłata operatora wpłynie do banku.',
    'settings.cardClearing.short.owner': 'Pieniądze ze sprzedaży kartą są liczone osobno, aż operator kart wypłaci je na rachunek bankowy.',
    'settings.cardClearing.alreadyOn':
      '„{method}” jest już objęta rozliczaniem kart: wpisz inną metodę albo wybierz Anuluj.',
    // task set3 P3: an association's kind and late-fee rows.
    'settings.association.what':
      'Określa, jak podgląd Form 1120-H mierzy test mieszkaniowy 85%.',
    'settings.association.choose': 'Wybierz rodzaj albo Anuluj.',
    'settings.association.same':
      'To już jest ustawiony rodzaj: wybierz drugi albo Anuluj.',
    'lateFee.what':
      'Opłata naliczana od zaległej należności; Twój agent przygotowuje opłaty za zwłokę według tej zasady.',
    'lateFee.choice.none': 'Bez opłaty za zwłokę',
    'lateFee.choice.charge': 'Naliczaj opłatę za zwłokę',
    'lateFee.same':
      'To już jest obowiązująca zasada: zmień jakieś pole albo Anuluj.',
    'lateFee.sameNone':
      'Nie ma zasady do usunięcia: wybierz Naliczaj opłatę za zwłokę albo Anuluj.',
    'company.title': 'Firma',
    'company.notSet': 'Nie ustawiono',
    'company.saved': 'Zapisano.',
    'company.unchanged': 'Nic się nie zmieniło: to już było zapisane.',
    'company.savedReadFailed': '{saved} Strona nie odczytała ponownie ustawień: odśwież ją, aby je zobaczyć.',
    'company.lapsed.one': '{count} zatwierdzona faktura wymaga teraz ponownego zatwierdzenia.',
    'company.lapsed.few': '{count} zatwierdzone faktury wymagają teraz ponownego zatwierdzenia.',
    'company.lapsed.many': '{count} zatwierdzonych faktur wymaga teraz ponownego zatwierdzenia.',
    'company.lapsed.other': '{count} zatwierdzonej faktury wymaga teraz ponownego zatwierdzenia.',
    'company.lapsedNext': 'Poproś agenta o ponowny wniosek o ich zatwierdzenie.',
    'company.lapsedSee': 'Zobacz je w Zatwierdzeniach, w filtrze „Zmienione od wniosku”',
    'company.lapse.address.one': 'Zatwierdzone, jeszcze niezaksięgowane faktury zawierają adres firmy. Po zapisaniu nowego {count} zatwierdzona faktura będzie wymagać ponownego zatwierdzenia.',
    'company.lapse.address.few': 'Zatwierdzone, jeszcze niezaksięgowane faktury zawierają adres firmy. Po zapisaniu nowego {count} zatwierdzone faktury będą wymagać ponownego zatwierdzenia.',
    'company.lapse.address.many': 'Zatwierdzone, jeszcze niezaksięgowane faktury zawierają adres firmy. Po zapisaniu nowego {count} zatwierdzonych faktur będzie wymagać ponownego zatwierdzenia.',
    'company.lapse.address.other': 'Zatwierdzone, jeszcze niezaksięgowane faktury zawierają adres firmy. Po zapisaniu nowego {count} zatwierdzonej faktury będzie wymagać ponownego zatwierdzenia.',
    'company.lapse.taxCode.one': 'Zatwierdzone faktury czekające na zaksięgowanie drukują ten numer podatkowy na e-fakturze. Po zapisaniu nowego {count} zatwierdzona faktura będzie wymagać ponownego zatwierdzenia.',
    'company.lapse.taxCode.few': 'Zatwierdzone faktury czekające na zaksięgowanie drukują ten numer podatkowy na e-fakturze. Po zapisaniu nowego {count} zatwierdzone faktury będą wymagać ponownego zatwierdzenia.',
    'company.lapse.taxCode.many': 'Zatwierdzone faktury czekające na zaksięgowanie drukują ten numer podatkowy na e-fakturze. Po zapisaniu nowego {count} zatwierdzonych faktur będzie wymagać ponownego zatwierdzenia.',
    'company.lapse.taxCode.other': 'Zatwierdzone faktury czekające na zaksięgowanie drukują ten numer podatkowy na e-fakturze. Po zapisaniu nowego {count} zatwierdzonej faktury będzie wymagać ponownego zatwierdzenia.',
    'company.lapse.email.one': 'Zatwierdzone faktury czekające na zaksięgowanie drukują ten e-mail na e-fakturze. Po zapisaniu nowego {count} zatwierdzona faktura będzie wymagać ponownego zatwierdzenia.',
    'company.lapse.email.few': 'Zatwierdzone faktury czekające na zaksięgowanie drukują ten e-mail na e-fakturze. Po zapisaniu nowego {count} zatwierdzone faktury będą wymagać ponownego zatwierdzenia.',
    'company.lapse.email.many': 'Zatwierdzone faktury czekające na zaksięgowanie drukują ten e-mail na e-fakturze. Po zapisaniu nowego {count} zatwierdzonych faktur będzie wymagać ponownego zatwierdzenia.',
    'company.lapse.email.other': 'Zatwierdzone faktury czekające na zaksięgowanie drukują ten e-mail na e-fakturze. Po zapisaniu nowego {count} zatwierdzonej faktury będzie wymagać ponownego zatwierdzenia.',
    'company.lapse.name.one': 'Zatwierdzone faktury czekające na zaksięgowanie drukują tę nazwę na e-fakturze. Po zapisaniu nowej {count} zatwierdzona faktura będzie wymagać ponownego zatwierdzenia.',
    'company.lapse.name.few': 'Zatwierdzone faktury czekające na zaksięgowanie drukują tę nazwę na e-fakturze. Po zapisaniu nowej {count} zatwierdzone faktury będą wymagać ponownego zatwierdzenia.',
    'company.lapse.name.many': 'Zatwierdzone faktury czekające na zaksięgowanie drukują tę nazwę na e-fakturze. Po zapisaniu nowej {count} zatwierdzonych faktur będzie wymagać ponownego zatwierdzenia.',
    'company.lapse.name.other': 'Zatwierdzone faktury czekające na zaksięgowanie drukują tę nazwę na e-fakturze. Po zapisaniu nowej {count} zatwierdzonej faktury będzie wymagać ponownego zatwierdzenia.',
    'company.name.label': 'Nazwa',
    'company.name.help': 'Na każdej fakturze i w każdym raporcie.',
    'company.name.field': 'Nowa nazwa',
    'company.tax.label.vn': 'Numer podatkowy (MST)',
    'company.tax.label.us': 'EIN',
    'company.tax.label.sg': 'UEN i numer rejestracji GST',
    'company.tax.label.in': 'GSTIN',
    'company.tax.label.pl': 'NIP',
    'company.tax.label.default': 'Numer podatkowy',
    'company.tax.help.vn': '10 cyfr albo 13 dla jednostki zależnej, np. 0101234567 lub 0101234567-001.',
    'company.tax.help.vnHousehold': '10 cyfr, 13 dla jednostki zależnej albo 12-cyfrowy osobisty numer identyfikacyjny właściciela.',
    'company.tax.help.us': '9 cyfr, np. 12-3456789.',
    'company.tax.help.in': '15 znaków, np. 27AAPFU0939F1ZV.',
    'company.tax.help.pl': '10 cyfr, np. 123-456-32-18.',
    'company.tax.refused.TAX_CODE_VN_SHAPE': 'Wietnamski numer podatkowy (MST) ma 10 cyfr albo 13 dla jednostki zależnej, np. 0101234567 lub 0101234567-001.',
    'company.tax.refused.TAX_CODE_VN_HOUSEHOLD_SHAPE': 'Numer podatkowy działalności rodzinnej ma 10 cyfr, 13 dla jednostki zależnej albo 12-cyfrowy osobisty numer identyfikacyjny właściciela.',
    'company.tax.refused.TAX_CODE_EIN_SHAPE': 'EIN ma 9 cyfr, np. 12-3456789.',
    'company.tax.refused.TAX_CODE_GSTIN_SHAPE': 'To nie jest GSTIN: ma on 15 znaków (kod stanu, PAN, numer podmiotu, litera lub cyfra i znak kontrolny), np. 27AAPFU0939F1ZV.',
    'company.tax.refused.TAX_CODE_NIP_SHAPE': 'NIP ma 10 cyfr, np. 123-456-32-18.',
    'company.tax.refused.TAX_CODE_NIP_CHECK': 'Ostatnia cyfra tego NIP nie zgadza się z pozostałymi, więc któraś cyfra jest błędna. Sprawdź go z dokumentem rejestracyjnym firmy.',
    'company.tax.sgValue': 'UEN {uen} · numer rejestracji GST {gst}',
    'company.tax.what': 'Drukowany na każdej fakturze i deklaracji.',
    'company.tax.whatSg': 'Drukowany na fakturach podatkowych i w deklaracji GST F5.',
    'company.tax.emptyClears': 'Zostaw puste, aby usunąć.',
    'company.emptyClears': 'Zostaw puste, aby usunąć.',
    'company.address.label': 'Adres',
    'company.address.help': 'Drukowany na każdej fakturze.',
    'company.address.addressLine1': 'Adres, wiersz 1',
    'company.address.addressLine2': 'Adres, wiersz 2 (opcjonalnie)',
    'company.address.city': 'Miejscowość',
    'company.address.state': 'Województwo lub region (opcjonalnie)',
    'company.address.postalCode': 'Kod pocztowy (opcjonalnie)',
    'company.address.country': 'Kraj',
    'company.address.required': 'Wypełnij to pole.',
    'company.email.label': 'E-mail',
    'company.email.help': 'Drukowany na fakturach, aby klienci mogli odpisać.',
    'company.phone.label': 'Telefon',
    'company.phone.help': 'Drukowany na fakturach.',
    'company.country.label': 'Kraj',
    'company.currency.label': 'Waluta',
    'company.fiscalYear.label': 'Rok obrotowy',
    'company.fiscalYear.value': 'od {start} do {end}',
    'company.fiscalYear.why': 'Ustawiony przy zakładaniu firmy. Każdy rok obejmuje te same miesiące.',
    'company.chart.label': 'Plan kont',
    'company.chart.why': 'Wynika z formy organizacyjnej.',
    'company.fixedWhy': 'Ustawione przy zakładaniu firmy.',
    'company.zone.countryChosen': 'Zapisz, aby używać strefy czasowej kraju.',
    'company.zone.utcChosen': 'Zapisz, aby wrócić do UTC.',
    'company.orgType.pickAnother': 'Wybierz formę inną niż obecna forma firmy.',
    'company.log.change': '{what}: {before} → {after}',
    'company.log.noChange': 'Dane firmy: bez zmian',
    'needsYou.heading': 'Czeka na Ciebie',
    'needsYou.none': 'Teraz nic na Ciebie nie czeka.',
    'needsYou.actionName': '{action}: {title}',
    'statusBand.label': 'Stan Twoich ksiąg',
    'nav.bank': 'Bank',
    'nav.vat': 'Rejestry VAT',
    'nav.activity': 'Działania agenta',
    'period.from': 'Od',
    'period.to': 'Do',
    'period.apply': 'Pokaż',
    'period.toBeforeFrom': 'Data „Do” jest wcześniejsza niż „Od”.',
    'date.placeholder': 'RRRR-MM-DD',
    'date.pick': 'Wybierz datę',
    'date.format': 'Wpisz datę w formacie {pattern}, na przykład 2026-12-31.',
    'date.noSuchDay':
      'Nie ma takiego dnia jak {date}. Wpisz istniejącą datę, na przykład 2026-12-31.',
    'statement.columns': 'Kolumny',
    'statement.columns.none': 'Jedna kolumna',
    'statement.columns.monthly': 'Według miesięcy',
    'statement.columns.quarterly': 'Według kwartałów',
    'statement.columns.yearly': 'Według lat',
    'statement.columns.costCenter': 'Według centrów kosztów',
    'statement.columns.project': 'Według projektów',
    'statement.cooperative': 'Spółdzielnie muszą stosować okólnik 71/2024 za lata od 2025. Sprawozdania tutaj są zgodne z okólnikiem 133. Nie składaj ich.',
    'statement.frame':
      '{title}: przewija się w bok, gdy jest szersze niż strona',
    'statement.openLedger': '{amount}: księga konta {account}, {column}',
    'statement.openPl':
      '{amount}: rachunek zysków i strat za tym stojący, {column}',
    'pl.withClosingEntries':
      'Tu liczone są zapisy zamykające, tak jak w bilansie.',
    'cf.tieOut':
      'Środki na początek {opening} + zmiana netto {change} = środki na koniec {closing}, zgodnie z kontami środków pieniężnych.',
    'cf.tieOutBroken':
      'Środki na początek {opening} + zmiana netto {change} nie dają środków na koniec {closing} według kont środków pieniężnych. Sprawdź klasyfikację poniżej.',
    'cf.tieOutBrought':
      'Środki na początek {opening} + wprowadzone salda otwarcia {brought} + zmiana netto {change} = środki na koniec {closing}, zgodnie z kontami środków pieniężnych.',
    'cf.tieOutBroughtBroken':
      'Środki na początek {opening} + wprowadzone salda otwarcia {brought} + zmiana netto {change} nie dają środków na koniec {closing} według kont środków pieniężnych. Sprawdź klasyfikację poniżej.',
    'cf.tieOutEntry': '{entry}, {date}',
    'cf.openingIncludesOne': '{amount} (w tym salda otwarcia z {entries})',
    'cf.openingIncludesMany': '{amount} (w tym salda otwarcia z {entries})',
    'cf.tieOutColumns': 'Jak sumuje się każda kolumna',
    'cf.tieOutColumnsBroken':
      'Jak sumuje się każda kolumna: jedna się nie zgadza',
    'side.dr': 'Wn',
    'side.cr': 'Ma',
    'home.waitingCount': 'Czeka: {what}',
    'list.and': ' i ',
    'count.batch.one': '{count} pakiet',
    'count.batch.few': '{count} pakiety',
    'count.batch.many': '{count} pakietów',
    'count.batch.other': '{count} pakietu',
    'count.single.one': '{count} pojedyncze zatwierdzenie',
    'count.single.few': '{count} pojedyncze zatwierdzenia',
    'count.single.many': '{count} pojedynczych zatwierdzeń',
    'count.single.other': '{count} pojedynczego zatwierdzenia',
    'count.document.one': '{count} dokument',
    'count.document.few': '{count} dokumenty',
    'count.document.many': '{count} dokumentów',
    'count.document.other': '{count} dokumentu',
    'posting.next': 'Zatwierdzono. Agent zaksięguje to teraz ({tool}).',
    'posting.advancing':
      'Zaksięgowano {posted} z {documents}. Agent zaksięguje resztę ({tool}).',
    'summary.cancel': 'anulowanie',
    'summary.agentReason': 'Agent: {reason}',
    'summary.agentReasonHint':
      'Uzasadnienie agenta podane przy tworzeniu tego zapisu. Nie jest częścią treści, którą zatwierdzasz.',
    'tb.title': 'Zestawienie obrotów i sald',
    'tb.format': 'Układ',
    'tb.format.plain': 'Konta',
    'tb.format.tt133': 'TT133 (Bảng CĐSPS, Wietnam)',
    'tb.col.account': 'Konto',
    'tb.col.opening': 'Bilans otwarcia',
    'tb.col.period': 'Obroty okresu',
    'tb.col.closing': 'Saldo końcowe',
    'tb.empty': 'Brak zapisów w tym okresie.',
    'tb.unbalanced':
      'Zestawienie obrotów i sald się nie bilansuje. Powiadom programistów; księgi wymagają sprawdzenia.',
    'ledger.title': 'Księga konta',
    'ledger.pick': 'Otwórz konto z zestawienia obrotów i sald.',
    'ledger.opening': 'Saldo początkowe',
    'ledger.openingEntry': 'Zapis bilansu otwarcia',
    'ledger.openingIncludes': 'obejmuje zapis bilansu otwarcia',
    'ledger.closing': 'Saldo końcowe',
    'ledger.totals': 'Obroty okresu',
    'ledger.empty': 'Brak zapisów na tym koncie w tym okresie.',
    'ledger.filters': 'Tak, jak liczy sprawozdanie:',
    'ledger.filter.costCenter': 'centrum kosztów {name}',
    'ledger.filter.noCostCenter': 'bez centrum kosztów',
    'ledger.filter.project': 'projekt {name}',
    'ledger.filter.noProject': 'bez projektu',
    'ledger.filter.closingExcluded': 'bez zapisów zamykających',
    'ledger.filter.sinceFiscalYear':
      'bilans otwarcia od {date}, początku roku obrotowego',
    'ledger.filter.movement': 'obroty w okresie {amount}',
    'ledger.filter.inCashFlow': '(w rachunku przepływów pieniężnych: {amount})',
    'ledger.filter.clear': 'Pokaż całą księgę',
    'ledger.col.date': 'Data',
    'ledger.col.document': 'Dokument',
    'ledger.col.party': 'Kontrahent',
    'ledger.col.remark': 'Uwagi',
    'ledger.col.balance': 'Saldo',
    'ledger.col.foreign': 'Kwota ({currency})',
    'ledger.col.foreignBalance': 'Saldo ({currency})',
    'ledger.problems':
      'Ta księga w otrzymanej postaci się nie sumuje. Powiadom programistów.',
    'ledger.problemRunning': 'Saldo bieżące jest błędne przy {doc} ({date}).',
    'ledger.problemTotals': 'Sumy nie są sumą zapisów.',
    'ledger.problemClosing':
      'Saldo końcowe nie równa się saldu początkowemu powiększonemu o zapisy.',
    'ledger.problemRunningForeign':
      'Saldo bieżące w walucie jest błędne przy {doc} ({date}).',
    'ledger.problemClosingForeign':
      'Saldo końcowe w walucie nie równa się saldu początkowemu powiększonemu o zapisy.',
    'ledger.group':
      'Konto syntetyczne: zapisy jego kont analitycznych ({accounts}).',
    'ledger.groupOwn':
      'Także zapisy na samym koncie syntetycznym lub na koncie pośrednim: {accounts}.',
    'docStatus.Draft': 'Szkic',
    'docStatus.Submitted': 'Zaksięgowany',
    'docStatus.Cancelled': 'Anulowany',
    'docStatus.Paid': 'Zaksięgowany · zapłacony',
    'docStatus.Unpaid': 'Zaksięgowany · niezapłacony',
    'docStatus.PartlyPaid': 'Zaksięgowany · częściowo zapłacony',
    'docStatus.Applied': 'Zaksięgowany · rozliczony',
    'docStatus.RefundDue': 'Zaksięgowany · do zwrotu',
    'docType.SalesInvoice': 'Faktura sprzedaży',
    'docType.SalesInvoice.return': 'Faktura korygująca sprzedaży',
    'docType.PurchaseInvoice': 'Faktura zakupu',
    'docType.PurchaseInvoice.return': 'Faktura korygująca zakupu',
    'docType.Payment': 'Płatność',
    'docType.Payment.Receive': 'Płatność przychodząca',
    'docType.Payment.Pay': 'Płatność wychodząca',
    'docType.JournalEntry': 'Polecenie księgowania',
    'docType.Shipment': 'Wydanie zewnętrzne (WZ)',
    'docType.PurchaseReceipt': 'Przyjęcie zewnętrzne (PZ)',
    'docType.StockMovement': 'Dokument magazynowy',
    'docType.StockMovement.MaterialReceipt': 'Przychód wewnętrzny (PW)',
    'docType.StockMovement.MaterialIssue': 'Rozchód wewnętrzny (RW)',
    'docType.StockMovement.MaterialTransfer':
      'Przesunięcie międzymagazynowe (MM)',
    'docType.StockMovement.Manufacture': 'Produkcja',
    'docType.SalesQuote': 'Oferta',
    'docType.Shipment.return': 'Zwrot od odbiorcy',
    'docType.PurchaseReceipt.return': 'Zwrot do dostawcy',
    'paymentType.Receive': 'Wpływ',
    'paymentType.Pay': 'Wypływ',
    'page.notFound':
      'Nie znaleziono: mogło zostać usunięte albo link jest nieaktualny.',
    'docPage.draft': 'Szkic: niczego nie zaksięgował.',
    'docPage.cancelled':
      'Anulowany: jego zapisy wystornowano (przekreślone poniżej).',
    'docPage.ledger': 'Zapisy w księdze',
    'docPage.noLedger': 'Brak zapisów w księdze.',
    'docPage.reverted': 'Przekreślone wiersze wystornowało anulowanie.',
    'docPage.approvals': 'Zatwierdzenia',
    'docPage.noApprovals': 'Żadne zatwierdzenie nie wymienia tego dokumentu.',
    'docPage.inBatch': 'dokument {position} z {count} w pakiecie',
    'docPage.settlements': 'Rozliczenia',
    'docPage.settledBy': 'Rozliczony poleceniami księgowania:',
    'docPage.notSettledByJe':
      'Żadne zaksięgowane polecenie księgowania nie rozlicza tej faktury.',
    // Issue 231: the Related records card and the link picker.
    'linkedRecords.title': 'Powiązane dokumenty',
    'linkedRecords.bankLine': 'Pozycja wyciągu',
    'linkedRecords.how.settles': 'Rozlicza',
    'linkedRecords.how.settlesLine': 'Rozlicza (wiersz {line})',
    'linkedRecords.how.revalues': 'Przewalutowuje',
    'linkedRecords.how.revaluesLine': 'Przewalutowuje (wiersz {line})',
    'linkedRecords.how.corrects': 'Koryguje rabat',
    'linkedRecords.how.linked': 'Powiązany',
    'linkedRecords.how.bankLine': 'Z banku',
    'linkedRecords.how.linkedHere': 'Powiązany z',
    'linkedRecords.how.correctedBy': 'Rabat korygowany przez',
    'linkedRecords.total': 'razem {amount}',
    'linkedRecords.totalWord': 'razem',
    'linkedRecords.col.how': 'Powiązanie',
    'linkedRecords.col.record': 'Dokument',
    'linkedRecords.col.date': 'Data',
    'linkedRecords.col.detail': 'Kontrahent lub opis',
    'linkedRecords.col.amount': 'Kwota',
    'linkedRecords.col.signed': 'Część zatwierdzenia',
    'linkedRecords.status.draft': 'szkic',
    'linkedRecords.status.cancelled': 'anulowany',
    'linkedRecords.status.missing': 'usunięty',
    'linkedRecords.change.added': 'dodany po prośbie',
    'linkedRecords.change.removed': 'usunięty po prośbie',
    'linkedRecords.changedSince': 'Powiązania zmieniły się po prośbie o zatwierdzenie, więc prośba jest nieaktualna. Poniżej powiązania, które podpisała, ze zmianami oznaczonymi.',
    'linkedRecords.signed': 'Część zatwierdzenia',
    'linkedRecords.notSigned': 'Nie jest częścią zatwierdzenia',
    'linkedRecords.hint.form': 'Opcjonalnie: powiąż fakturę, płatność, wpis lub pozycję wyciągu, które ten wpis koryguje, aby zatwierdzający widział dlaczego.',
    'linkedRecords.hint.own': 'Nic nie jest powiązane. Powiąż fakturę, płatność, wpis lub pozycję wyciągu, które ten wpis koryguje, aby zatwierdzający widział dlaczego.',
    'linkedRecords.hint.agent': 'Nic nie jest powiązane: żaden dokument nie mówi, co ten wpis koryguje. {agent} przygotował szkic i powiązuje jego dokumenty.',
    'linkedRecords.hint.person': 'Nic nie jest powiązane: żaden dokument nie mówi, co ten wpis koryguje. {person} przygotował szkic i może powiązać dokumenty.',
    'linkedRecords.hint.unknown': 'Nic nie jest powiązane: żaden dokument nie mówi, co ten wpis koryguje.',
    'linkedRecords.pick.title': 'Powiąż dokumenty',
    'linkedRecords.pick.type': 'Rodzaj dokumentu',
    'linkedRecords.pick.search': 'Znajdź zaksięgowany dokument',
    'linkedRecords.pick.searchHelp': 'Szuka zaksięgowanych dokumentów po numerze, kontrahencie lub kwocie.',
    'linkedRecords.pick.searching': 'Szukam…',
    'linkedRecords.pick.none': 'Żaden zaksięgowany dokument nie pasuje.',
    'linkedRecords.pick.add': 'Powiąż {name}',
    'linkedRecords.pick.remove': 'Usuń {name}',
    'linkedRecords.pick.chosen': 'Do powiązania',
    'linkedRecords.pick.max': 'Najwyżej 20 powiązanych dokumentów.',
    'linkedRecords.pick.save': 'Zapisz powiązania',
    'linkedRecords.pick.saving': 'Zapisuję…',
    'linkedRecords.pick.saved': 'Powiązania zapisane. Jeśli już poproszono o zatwierdzenie, poproś ponownie: prośba jest teraz nieaktualna.',
    'linkedRecords.refused.JOURNAL_LINK_NOT_FOUND': 'Nie ma takiego dokumentu.',
    'linkedRecords.refused.JOURNAL_LINK_TWICE': 'Już powiązany.',
    'linkedRecords.refused.JOURNAL_LINK_TOO_MANY': 'Najwyżej 20 powiązanych dokumentów.',
    'linkedRecords.refused.JOURNAL_LINK_DRAFT': 'Szkicu nie można powiązać: powiąż go po zaksięgowaniu.',
    'linkedRecords.refused.JOURNAL_LINK_SELF': 'Wpis nie może być powiązany sam ze sobą.',
    'linkedRecords.refused.JOURNAL_LINK_SETTLED_BY_LINE': 'Wiersz tego wpisu już go rozlicza lub przewalutowuje, więc jest powiązany bez linku.',
    'linkedRecords.refused.JOURNAL_LINK_BANK_LINE': 'Własna pozycja wyciągu tego wpisu jest już powiązana, bez linku.',
    'linkedRecords.refused.JOURNAL_LINK_CORRECTS': 'Ten wpis koryguje jego rabat, więc jest już powiązany, bez linku.',
    'linkedRecords.refused.notLinked': 'Nie powiązano: {message}',
    'ownFiles.attach': 'Załącz plik',
    'ownFiles.types': 'PDF, PNG, JPEG, WebP, XML, CSV lub Excel, każdy do 10 MB.',
    'ownFiles.none': 'Brak plików. Załącz to, z czego powstał ten szkic (paragon, fakturę, arkusz), aby zatwierdzający mógł to sprawdzić.',
    'ownFiles.sending': 'Załączanie {n} z {count}: {file}',
    'ownFiles.attached': 'Załączone pliki: {count}.',
    'ownFiles.already': '{file} jest już załączony jako {as}: nic nie wysłano ponownie.',
    'ownFiles.renamed': 'Ten szkic ma już plik {file}, więc nowy załączono jako {as}.',
    'ownFiles.chipRenamed': 'Plik {file} jest już wybrany, więc ten zostanie załączony jako {as}.',
    'ownFiles.chosenAgain': 'Plik {file} jest już wybrany.',
    'ownFiles.removed': 'Usunięto {file} ze szkicu.',
    'ownFiles.putBackAs': 'Plik {file} wrócił: ten sam co wcześniej, więc nic zatwierdzonego się nie zmienia.',
    'ownFiles.notAttached': 'Tych plików nie załączono:',
    'ownFiles.pick.type': 'Ten typ nie jest przyjmowany. Zapisz go jako PDF albo użyj obrazu, XML, CSV lub Excela.',
    'ownFiles.pick.size': 'Większy niż 10 MB. Zmniejsz go (PDF w niższej rozdzielczości lub podzielony) i załącz ponownie.',
    'ownFiles.pick.empty': 'Plik jest pusty.',
    'ownFiles.remove': 'Usuń',
    'ownFiles.removeNamed': 'Usuń {file}',
    'ownFiles.missing': 'Brak pliku',
    'ownFiles.missingOwn': 'Pliku nie ma w folderze firmy. Jego zapis i skrót są nienaruszone: przywróć kopię z tym SHA-256 albo go usuń.',
    'ownFiles.missingOther': 'Pliku nie ma w folderze firmy. Może wrócić tylko z kopii o tym SHA-256.',
    'ownFiles.putBack': 'Przywróć plik',
    'ownFiles.putBackNamed': 'Przywróć {file}',
    'ownFiles.signedMissing': 'Brakuje w folderze firmy pliku podpisanego w tym zatwierdzeniu. To, co podpisano, jest nienaruszone (skrót); zniknęła tylko kopia.',
    'ownFiles.waiting': 'Ten szkic czeka na zatwierdzenie. Zmiana plików lub powiązanych dokumentów odsyła go do ponownego zatwierdzenia.',
    'ownFiles.ask.title': 'Zatwierdzenie',
    'ownFiles.ask.stale': 'Szkic zmienił się od ostatniej prośby, więc ona nie może go już zaksięgować. Poproś ponownie.',
    'ownFiles.refused.notYours': 'Tylko autor szkicu zmienia tu jego pliki.',
    'ownFiles.refused.notSame': 'To nie ten sam plik: jego SHA-256 różni się od zapisanego w szkicu. Nic nie wysłano.',
    'ownFiles.missingPosted': 'Pliku nie ma w folderze firmy. Zaksięgowany zapis i jego skrót są nienaruszone: przywróć kopię z tym SHA-256; nic w zapisie się nie zmienia.',
    'ownFiles.refused.notSamePosted': 'To nie ten sam plik: jego SHA-256 różni się od zapisanego w tym dokumencie. Nic nie zapisano.',
    'ownFiles.refused.type': 'Ten typ nie jest przyjmowany. Zapisz go jako PDF albo użyj obrazu, XML, CSV lub Excela.',
    'ownFiles.refused.mismatch': 'Zawartość nie zgadza się z nazwą (pierwsze bajty nie pasują). Zapisz go ponownie we właściwym formacie.',
    'ownFiles.refused.size': 'Większy niż 10 MB. Zmniejsz go i załącz ponownie.',
    'ownFiles.refused.notDraft': 'To już nie jest szkic: pliki załącza się tylko do szkiców.',
    'ownFiles.onDraftPage': 'Prośba o zatwierdzenie już istnieje: zmieniaj pliki na stronie szkicu, która mówi, co zmiana zrobi z prośbą.',
    'ownFiles.openDraft': 'Otwórz szkic',
    'ownFiles.attachedBy': 'Załączył(a): {who}',
    'ownFiles.attachedAtBy': 'Załączono {at}, przez: {who}',
    'ownFiles.putBackBy': 'Przywrócono, przez: {who}',
    'ownFiles.putBackAtBy': 'Przywrócono {at}, przez: {who}',
    'settles.label': 'Rozlicza',
    'settles.party': 'Wszystkie dla {party}',
    // #69 D1 (ui r124): an invoice's payments and credits, its history.
    'settle.title': 'Płatności i korekty',
    'settle.titleNote': 'Rozliczenie i zwroty',
    'settle.applied': 'Odliczono {amount} od',
    'settle.none': 'Nic jeszcze nie zapłacono ani nie skorygowano.',
    'settle.noneNote': 'Nic jeszcze nie zwrócono.',
    'settle.col.date': 'Data',
    'settle.col.document': 'Dokument',
    'settle.col.how': 'Sposób',
    'settle.col.amount': 'Kwota',
    'settle.col.inCurrency': 'W {currency}',
    'settle.kind.payment': 'Płatność',
    'settle.kind.creditNote': 'Korekta',
    'settle.kind.journal': 'Polecenie księgowania',
    'settle.kind.revaluation': 'Przeliczenie po kursie zamknięcia',
    'settle.kind.loyalty': 'Punkty lojalnościowe',
    'settle.owed': 'Pozostało do zapłaty',
    'settle.owedBack': 'Pozostało do zwrotu',
    'settle.due': 'Termin {date}',
    'settle.noTie':
      'Te pozycje nie sumują się do kwoty pozostałej do zapłaty. Pokazana kwota pochodzi z ksiąg: sprawdź fakturę, zanim na niej polegasz.',
    'settle.waiting': 'Jeszcze niezaksięgowane:',
    'settle.review.payment': 'Sprawdź płatność',
    'settle.review.creditNote': 'Sprawdź korektę',
    'settle.review.journal': 'Sprawdź polecenie księgowania',
    'settle.review.revaluation': 'Sprawdź przeliczenie',
    'settle.review.approval': 'Sprawdź zatwierdzenie',
    'settle.waitingPending': 'Czeka na Twoje zatwierdzenie',
    'settle.waitingApproved': 'Zatwierdzona: agent ją zaksięguje',
    'settle.waitingRejected': 'Odrzucona',
    'settle.noApproval': 'Brak otwartego zatwierdzenia',
    'settle.seeApproval': 'Zobacz zatwierdzenie',
    'history.title': 'Historia',
    'history.drafted': 'Utworzono szkic',
    'history.requested': 'Poproszono o zatwierdzenie',
    'history.requestedAgain': 'Ponowna prośba o zatwierdzenie',
    'history.approved': 'Zatwierdzono',
    'history.rejected': 'Odrzucono',
    'history.posted': 'Zaksięgowano',
    'history.cancelled': 'Anulowano',
    'history.confirmed': 'Potwierdzono',
    'history.by': 'przez {by}',
    'history.byUnknown': 'nie zapisano, kto go utworzył',
    'settle.overdue.one': '{count} dzień po terminie',
    'settle.overdue.few': '{count} dni po terminie',
    'settle.overdue.many': '{count} dni po terminie',
    'settle.overdue.other': '{count} dnia po terminie',
    'bank.title': 'Bank',
    'bank.col.account': 'Konto',
    'bank.col.ledger': 'Saldo w księgach',
    'bank.col.ledger.owner': 'W twoich księgach',
    'bank.col.statement': 'Saldo wyciągu',
    'bank.col.state': 'Uzgodnienie',
    'bank.col.description': 'Opis',
    'bank.col.in': 'Wpływy',
    'bank.col.out': 'Wydatki',
    'bank.col.match': 'Dopasowano do',
    'bank.differs': 'Różnica: {difference}',
    'bank.matches': 'Uzgodnione',
    'bank.noStatement': 'Brak wyciągu',
    'bank.noBalances': 'Wyciąg zaimportowany bez sald',
    'bank.ledgerAt': 'Księgi na {date}: {balance}',
    'bank.drafted': 'szkic, jeszcze niezaksięgowany',
    'bank.unreconciledCount': 'Niedopasowane pozycje wyciągu: {count}',
    'bank.lines': 'Pozycje wyciągu: {account}',
    'bank.status.all': 'Wszystkie',
    'bank.status.unreconciled': 'Niedopasowane',
    'bank.status.reconciled': 'Dopasowane',
    'bank.unmatched': 'Niedopasowana',
    'bank.reconciled': 'Uzgodniona',
    'bank.pick': 'Wybierz konto, aby zobaczyć pozycje jego wyciągu.',
    'cardClearing.title': 'Wpływy z kart w drodze',
    'cardClearing.what': 'Sprzedaż kartą czeka na koncie rozliczeniowym, aż operator kart wypłaci ją na rachunek bankowy. Ta strona pokazuje, co jeszcze czeka, i przygotowuje wypłatę z wiersza wyciągu, na którym wpłynęła.',
    'cardClearing.what.owner': 'Pieniądze ze sprzedaży kartą czekają tutaj, aż operator kart wypłaci je na rachunek bankowy. Ta strona pokazuje, co jeszcze czeka, i przygotowuje wypłatę z wiersza wyciągu, na którym wpłynęła.',
    'cardClearing.none': 'Nie ma jeszcze metody płatności kartą. Właściciel włącza rozliczanie kart w Ustawieniach.',
    'cardClearing.method': 'Metoda płatności kartą',
    'cardClearing.pickMethod': 'Wybierz metodę płatności kartą.',
    'cardClearing.state.on': '{method} korzysta z rozliczania kart: jej wpływy czekają na {account}.',
    'cardClearing.state.noAccount': '{method} nie księguje na żadne konto, więc rozliczanie kart nie jest dla niej włączone.',
    'cardClearing.state.never': '{method} księguje na {account}, które nie jest kontem rozliczeniowym: rozliczanie kart nigdy nie zostało dla niej włączone.',
    'cardClearing.state.moved': '{method} księguje teraz na {account}, a nie na swoje konto rozliczeniowe {clearing}: przeniesiono ją z rozliczania kart.',
    'cardClearing.noneOn': 'Żadna metoda płatności kartą nie korzysta jeszcze z rozliczania kart:',
    'cardClearing.turnOn': 'Właściciel włącza rozliczanie kart',
    'cardClearing.inSettings': 'w Ustawieniach.',
    'cardClearing.cardName': 'Karta',
    'cardClearing.cardNameBoth': 'Karta (Card)',
    'cardClearing.draftedHelp': 'Każdą zatwierdza się na jej własnej stronie, a potem stamtąd księguje; do zaksięgowania jej wpływy nadal liczą się jako czekające.',
    'cardClearing.asOf': 'Na dzień',
    'cardClearing.on': '{method}: wpływy z kart na {account}',
    'cardClearing.balance': 'Saldo na {date}',
    'cardClearing.available': 'Do wypłaty jeszcze',
    'cardClearing.oldest': 'Najstarsze wpływy, które jeszcze czekają, są z {date}: sprzed {days} dni.',
    'cardClearing.nothingWaiting': 'Nic nie czeka: wpływy z każdego dnia są wypłacone.',
    'cardClearing.days': 'Dni z wpływami, które jeszcze czekają, od najstarszego',
    'cardClearing.col.date': 'Dzień sprzedaży',
    'cardClearing.col.taken': 'Pobrano',
    'cardClearing.col.waiting': 'Jeszcze czeka',
    'cardClearing.drafted': 'Wypłaty przygotowane, jeszcze niezaksięgowane',
    'cardClearing.draftedLine': 'z {date}: {gross}',
    'cardClearing.payout.title': 'Przygotuj wypłatę',
    'cardClearing.payout.what': 'Gdy wypłata od operatora dotrze do banku, wybierz jej wiersz z wyciągu. Wypłata zostanie przygotowana i poczeka na zatwierdzenie: nic nie zostanie zaksięgowane przed zatwierdzeniem.',
    'cardClearing.payout.bank': 'Rachunek, na który wpłynęła',
    'cardClearing.payout.pickBank': 'Wybierz rachunek bankowy',
    'cardClearing.payout.noBank': 'Nie ma rachunku bankowego do wyboru: konto rozliczeniowe metody kartowej nie jest proponowane, bo wypłata przenosi z niego pieniądze do banku. Twój agent dodaje rachunek bankowy, na który płaci operator kart.',
    'cardClearing.payout.line': 'Wiersz wypłaty na wyciągu',
    'cardClearing.payout.noLines': '{bank} nie ma niedopasowanego wiersza wpływu. Najpierw zaimportuj wyciąg z wypłatą.',
    'cardClearing.payout.lineMissing': 'Wybierz wiersz wypłaty.',
    'cardClearing.payout.fees': 'Opłaty operatora potrącone z wypłaty (opcjonalnie)',
    'cardClearing.payout.feesHelp': 'Kwota z wiersza plus opłaty schodzi z konta rozliczeniowego; opłaty księgują się na konto opłat za karty.',
    'cardClearing.payout.feesBad': 'Kwota, np. 12.50.',
    'cardClearing.payout.remark': 'Notatka (opcjonalnie)',
    'cardClearing.payout.send': 'Przygotuj wypłatę',
    'cardClearing.payout.done': 'Przygotowano wypłatę {name} z {date}: {gross} z {account}, {net} na {bank}, opłaty {fees}.',
    'cardClearing.payout.waits': 'Czeka na zatwierdzenie jako {id}; nic jeszcze nie zaksięgowano.',
    'cardClearing.payout.open': 'Otwórz zatwierdzenie',
    'cardClearing.payout.second': 'Ta firma wymaga drugiego zatwierdzającego, więc decyduje ktoś inny niż Ty.',
    'cardClearing.line.drafted': 'już dopasowany do wersji roboczej',
    'cardClearing.line.reconciled': 'już uzgodniony',
    'cardClearing.refused.aboveClearing': 'Wypłata {gross} z {date} to więcej, niż {account} może jeszcze wypłacić: {available}. Saldo wynosi {balance}, a najniższe od {date} to {lowest}, dnia {lowestOn}. Nie może wyjść więcej, niż wpłynęło; obciążenie zwrotne lub rezerwa to osobny zapis. Nic nie przygotowano.',
    'cardClearing.refused.aboveClearingDrafted': 'Wypłata {gross} z {date} to więcej, niż {account} może jeszcze wypłacić: {available}. Saldo wynosi {balance}, najniższe od {date} to {lowest}, dnia {lowestOn}, a {drafted} jest już przygotowane jako wypłaty. Nie może wyjść więcej, niż wpłynęło; obciążenie zwrotne lub rezerwa to osobny zapis. Nic nie przygotowano.',
    'cardClearing.refused.lineNotOpen': 'Ten wiersz wyciągu jest {status}: wypłatę przygotowuje się tylko z niedopasowanego wiersza. Nic nie przygotowano.',
    'cardClearing.refused.notCard': '„{method}” nie jest metodą płatności kartą: gotówka, bank i przelew oraz metoda przyjmująca gotówkę to nie pieniądze z kart. Zostaw nazwę pustą, aby użyć „Card”, lub nazwij drugiego operatora, np. „Card (Processor B)”. Nic nie zmieniono.',
    'cardClearing.refused.methodInSession': 'Metoda „{method}” ma płatności w niezaksięgowanych zmianach kasy: {sessions}. Najpierw je zamknij i zaksięguj, potem włącz rozliczanie kart. Nic nie zmieniono.',
    'cardClearing.refused.tillOpen': 'Kasa ma niezaksięgowaną zmianę {session}. Najpierw ją zamknij i zaksięguj, potem włącz rozliczanie kart. Nic nie zmieniono.',
    'cardClearing.refused.accountClosed': '{account} jest zamknięte, więc wpływy z kart nie mogą na nim ani pod nim czekać. Otwórz je ponownie w planie kont lub zapytaj księgowego. Nic nie zmieniono.',
    'cardClearing.refused.notClearing': '{account} istnieje, ale wpływy z kart nie mogą na nim czekać: konto rozliczeniowe to konto aktywów typu Bank, które nie jest nagłówkiem. Zmień je w planie kont lub zapytaj księgowego. Nic nie zmieniono.',
    'cardClearing.refused.notFee': '{account} istnieje, ale opłaty za karty nie mogą się na nim księgować: konto opłat to konto kosztów, które nie jest nagłówkiem. Zmień je w planie kont lub zapytaj księgowego. Nic nie zmieniono.',
    'cardClearing.refused.parentHasPostings': 'Konto rozliczeniowe ma być pod {account}, które ma własne zapisy, więc nie może mieć podkonta. Zapytaj księgowego, gdzie mają trafiać wpływy z kart. Nic nie zmieniono.',
    'cardClearing.refused.parentIsClearing': '{account} pozostaje jednym kontem typu Bank, na które trafiają wpływy z kart, więc konto drugiego operatora nie może być pod nim. Zapytaj księgowego, gdzie mają trafiać jego wpływy. Nic nie zmieniono.',
    'cardClearing.refused.chartUnknown': 'Plan kont tej firmy nie ma miejsca na konta rozliczania kart (grupy rachunków bankowych lub kosztów, pod którą trafiają). Zapytaj księgowego. Nic nie zmieniono.',
    'cardClearing.settings.title': 'Rozliczanie kart',
    'cardClearing.settings.what': 'Gdy rozliczanie kart jest włączone, sprzedaż kartą czeka na koncie rozliczeniowym, aż wypłata operatora dotrze do banku, a opłaty operatora księgują się na osobne konto. Włącza je tylko właściciel, z powodem; jest to zapisywane. Nie da się go tu wyłączyć.',
    'cardClearing.settings.noMethods': 'Nie ma jeszcze metody płatności kartą.',
    'cardClearing.settings.page': 'Zobacz wpływy z kart w drodze',
    'cardClearing.settings.method': 'Metoda płatności kartą (opcjonalnie)',
    'cardClearing.settings.methodHelp': 'Zostaw puste dla „Card”. Inną nazwę podaj tylko dla drugiego operatora kart, np. „Card (Processor B)”.',
    'cardClearing.settings.save': 'Włącz rozliczanie kart',
    'cardClearing.settings.done': 'Rozliczanie kart jest włączone dla „{method}”: sprzedaż kartą czeka na {clearing}, aż operator wypłaci, a opłaty księgują się na {fees}.',
    'cardClearing.settings.made': 'Utworzono {account}.',
    'cardClearing.settings.used': '{account} już istniało i jest używane.',
    'cardClearing.settings.itself': '{clearing} ma już typ Bank, więc samo jest kontem rozliczeniowym; nie utworzono podkonta.',
    'cardClearing.settings.heading': '{group} nie miało własnych zapisów, więc jest teraz nagłówkiem, z {clearing} pod nim.',
    'cardClearing.settings.methodMade': 'Utworzono metodę „{method}”.',
    'cardClearing.settings.methodElsewhere': '„{method}” księguje na {account} i zostało bez zmian, więc jego sprzedaż kartą nie czeka na {clearing}. Aby kierować ją na {clearing}, poproś agenta o przestawienie „{method}”.',
    'cardClearing.settings.noAccount': 'żadne konto',
    'cardClearing.settings.nonprofit': 'Opłaty od darowizn mogą być kosztami pozyskiwania środków: osoba przygotowująca może je przeklasyfikować z {fees} na potrzeby formularza 990.',
    'cardClearing.settings.before': 'Wcześniejsze wpływy z kart zostają na koncie, na które je zaksięgowano; przeniesienie to zapis w dzienniku, jeśli chcesz.',
    'bank.truncated': 'Pokazano pierwsze {shown} z {total} pozycji.',
    'bank.lineCount.one': '{count} pozycja',
    'bank.lineCount.few': '{count} pozycje',
    'bank.lineCount.many': '{count} pozycji',
    'bank.lineCount.other': '{count} pozycji',
    'bank.noAccounts': 'Nie ma jeszcze kont bankowych',
    'bank.noAccountsHelp':
      'Konto bankowe pojawi się tutaj, gdy Twój agent doda je do planu kont.',
    'bank.empty.all': 'Na tym koncie nie ma jeszcze pozycji wyciągu',
    'bank.empty.unreconciled': 'Wszystkie pozycje na tym koncie są dopasowane',
    'bank.empty.reconciled':
      'Na tym koncie nie ma jeszcze dopasowanych pozycji',
    // issue 109 (ui r141): the VAT return 01/GTGT page.
    'nav.revenueTax': 'Podatek od przychodu',
    'nav.vatReturn': 'Deklaracja VAT (01/GTGT)',
    'nav.gstF5': 'Deklaracja GST F5',
    'nav.einvoices': 'E-faktury',
    'einv.state.notYet': 'Jeszcze niewystawiona',
    'einv.stateHelp.notSent': 'Zatwierdzona i zaksięgowana, ale niewysłana do dostawcy:',
    'einv.refusedTodoReader': 'Właściciel może ponowić albo anulować fakturę w księgach i przygotować ją ponownie.',
    'einv.unknownCause.timeout': 'Dostawca nie odpowiedział na czas.',
    'einv.unknownCause.unreachable': 'Pacioli nie mogło połączyć się z dostawcą.',
    'einv.unknownCause.interrupted': 'Pacioli zatrzymało się w trakcie wysyłki.',
    'einv.unknownCause.lookupNone': 'Dostawca odpowiedział, że ma tę fakturę, ale nie znalazł jej przy sprawdzeniu.',
    'einv.unknownCause.oddAnswer': 'Odpowiedź dostawcy nie mówiła ani o wystawieniu, ani o odrzuceniu.',
    'einv.unknownCause.unclear': 'Pacioli nie wie, co zrobił dostawca.',
    'einv.unknownTodoReader': 'Ponowienie przez właściciela najpierw pyta dostawcę, czy ma tę fakturę, i wysyła ją tylko, jeśli nie: nigdy nie jest wystawiana dwa razy.',
    'einv.retry.done.issued': 'Ponowiono: wystawiona.',
    'einv.retry.done.refused': 'Ponowiono: znowu odrzucona; zobacz odpowiedź dostawcy.',
    'einv.retry.done.unknown': 'Ponowiono: dostawca nadal nie odpowiada. Spróbuj później.',
    'einv.retry.done.queued': 'Ponownie w kolejce: trafi do dostawcy w ciągu minuty.',
    'einv.retry.done.sending': 'Wysyłana teraz do dostawcy. Strona odczyta ją ponownie za chwilę.',
    'einv.retry.done.still': 'Wciąż wysyłana. Strona przestała sama odczytywać: przeładuj ją za minutę, by zobaczyć wynik.',
    'einv.noneForDates': 'Brak e-faktur w tych datach.',
    'einv.card.refused': 'Dostawca ją odrzucił: otwórz, by zobaczyć dlaczego.',
    'einv.card.unknown': 'Brak odpowiedzi dostawcy: otwórz, by zobaczyć, co dalej.',
    'einv.card.refusedCancelled': 'Odrzucona, potem anulowana w księgach: nic do zrobienia.',
    'einv.card.unknownCancelled': 'Brak odpowiedzi dostawcy, potem anulowana w księgach: nic do zrobienia.',
    'einv.card.why': 'Zobacz dlaczego',
    'credentials.read.einvoice': 'E-faktura, {invoice}',
    'einv.title': 'E-faktury',
    'einv.heading': 'E-faktura faktury',
    'einv.back': 'Wszystkie e-faktury',
    'einv.off': 'Pacioli nie wystawia jeszcze e-faktur dla tej firmy: wystawiaj je dalej w programie dostawcy.',
    'einv.settings': 'Wystawiane przez {provider}, wzór {template}, seria {series} (faktury z datą w {year} drukują {symbol}), dla faktur sprzedaży z datą od {from}.',
    'einv.settingsNoSymbol': 'Wystawiane przez {provider}, wzór {template}, seria {series}, dla faktur sprzedaży z datą od {from}.',
    'einv.symbolIssue.templateMissing': 'Nie ustawiono wzoru (mẫu số), więc Pacioli nie może podać symbolu drukowanego na fakturach (okólnik 91/2026 art. 4).',
    'einv.symbolIssue.template': 'Wzór (mẫu số) nie jest jedną cyfrą od 1 do 9, więc Pacioli nie może podać symbolu drukowanego na fakturach (okólnik 91/2026 art. 4).',
    'einv.symbolIssue.templateDigit': 'Seria zaczyna się inną cyfrą niż wzór: symbol to jednocyfrowy wzór, a po nim seria z rokiem każdej faktury (okólnik 91/2026 art. 4), więc jedno z nich jest błędne.',
    'einv.symbolIssue.seriesLength': 'Seria (ký hiệu) nie ma czterech znaków bez roku ani sześciu z dwiema cyframi roku po pierwszej literze, więc Pacioli nie może podać symbolu drukowanego na fakturach (okólnik 91/2026 art. 4 i załącznik I).',
    'einv.symbolFault.templateMissing': 'Nie ustawiono wzoru (mẫu số)',
    'einv.symbolFault.template': 'Wzór (mẫu số) nie jest jedną cyfrą od 1 do 9',
    'einv.symbolIssue.both': '{template}, a seria (ký hiệu) nie ma czterech znaków bez roku ani sześciu z dwiema cyframi roku po pierwszej literze, więc Pacioli nie może podać symbolu drukowanego na fakturach (okólnik 91/2026 art. 4 i załącznik I).',
    'einv.symbolCheck': 'Sprawdź wzór i serię u dostawcy, zanim faktury zostaną zatwierdzone. Właściciel ustawia je w Ustawieniach.',
    'einv.symbolCheckOwnerLink': 'Ustaw je w Ustawieniach.',
    'einv.noSymbol.series': 'Nie wystawiono: gdy ją zatwierdzono, nie była ustawiona seria e-faktury (ký hiệu), więc nie ma symbolu ({rule}). Ustawienie serii teraz niczego tu nie zmienia: zatwierdzono ją bez serii, więc nie można jej wystawić.',
    'einv.noSymbol.template': 'Nie wystawiono: gdy ją zatwierdzono, nie był ustawiony wzór e-faktury (mẫu số), więc nie ma symbolu ({rule}). Ustawienie wzoru teraz niczego tu nie zmienia: zatwierdzono ją bez wzoru, więc nie można jej wystawić.',
    'einv.noSymbol.both': 'Nie wystawiono: gdy ją zatwierdzono, nie był ustawiony ani wzór (mẫu số), ani seria (ký hiệu) e-faktury, więc nie ma symbolu ({rule}). Ustawienie ich teraz niczego tu nie zmienia: zatwierdzono ją bez nich, więc nie można jej wystawić.',
    'einv.noSymbol.pair': 'Nie wystawiono: gdy ją zatwierdzono, jej wzór i seria e-faktury nie dawały symbolu ({rule}): {faults}. Zmiana ich teraz niczego tu nie zmienia: zatwierdzono ją z nimi, więc nie można jej wystawić.',
    'einv.noSymbol.pairNamed': 'Nie wystawiono: gdy ją zatwierdzono, jej wzór {template} i seria {series} nie dawały symbolu ({rule}): {faults}. Zmiana ich teraz niczego tu nie zmienia: zatwierdzono ją z nimi, więc nie można jej wystawić.',
    'einv.noSymbol.pairSigned': 'Nie wystawiono: zatwierdzono ją z symbolem {symbol}, a dzisiejsze kontrole odrzucają jej serię: {faults}. Nie zostanie wysłana z tym symbolem.',
    'einv.noSymbol.fault.template': 'wzór nie jest jedną cyfrą od 1 do 9',
    'einv.noSymbol.fault.templateDigit': 'seria zaczyna się inną cyfrą niż wzór',
    'einv.noSymbol.fault.seriesLength': 'seria nie ma czterech znaków bez roku ani sześciu z dwiema cyframi roku po pierwszej literze',
    'einv.noSymbol.fault.seriesFirst': 'seria nie zaczyna się od C ani K',
    'einv.noSymbol.fault.seriesKind': 'litera po roku nie jest jedną z T, D, L, M, N, B, G, H, X, F',
    'einv.noSymbol.fault.seriesLetters': 'dwa ostatnie znaki serii nie są literami',
    'einv.noSymbol.wayOut': 'Aby ją wystawić: właściciel {fix} {settings}; potem {redo}.',
    'einv.noSymbol.wayOutNoSettings': 'Aby ją wystawić: {redo}.',
    'einv.noSymbol.fix.series': 'ustawia serię',
    'einv.noSymbol.fix.template': 'ustawia wzór',
    'einv.noSymbol.fix.both': 'ustawia oba',
    'einv.noSymbol.fix.pair': 'poprawia je',
    'einv.noSymbol.inSettings': 'w Ustawieniach',
    'einv.noSymbol.now.series': 'Seria jest już ustawiona (faktury z datą w {year} drukują {symbol}).',
    'einv.noSymbol.now.template': 'Wzór jest już ustawiony (faktury z datą w {year} drukują {symbol}).',
    'einv.noSymbol.now.both': 'Wzór i seria są już ustawione (faktury z datą w {year} drukują {symbol}).',
    'einv.noSymbol.now.pair': 'Wzór i seria dają teraz symbol (faktury z datą w {year} drukują {symbol}).',
    'einv.noSymbol.redo': 'ta faktura zostaje anulowana (nic nie wystawiono), a w jej miejsce przygotowuje się nową, obie do zatwierdzenia przez właściciela',
    'einv.noSymbol.redoCreditNote': 'ta faktura korygująca zostaje anulowana (nic nie wystawiono; e-faktura jej faktury pozostaje wystawiona), a do faktury przygotowuje się nową fakturę korygującą, obie do zatwierdzenia przez właściciela',
    'einv.noSymbol.stale': 'Faktury zatwierdzone, ale jeszcze nie zaksięgowane, tracą ważność, gdy zmieni się wzór lub seria, i wymagają ponownego zatwierdzenia.',
    'einv.noSymbol.seriesYear': 'Nie wystawiono: gdy ją zatwierdzono, jej seria to {series}, wskazująca rok {named}, a ma datę w {year}, więc nie ma symbolu dla swojego roku ({rule}). W Ustawieniach nic nie trzeba zmieniać: seria jest teraz zapisywana bez roku.',
    'einv.noSymbol.seriesYearPlain': 'Nie wystawiono: gdy ją zatwierdzono, jej seria wskazywała inny rok niż data faktury, więc nie ma symbolu dla swojego roku ({rule}). W Ustawieniach nic nie trzeba zmieniać: seria jest teraz zapisywana bez roku.',
    'einv.noSymbol.next': 'Symbol nowej faktury pochodzi z Ustawień: {symbol} dla daty w {year}.',
    'einv.noSymbol.nextCreditNote': 'Symbol nowej faktury korygującej pochodzi z Ustawień: {symbol} dla daty w {year}.',
    'einvSettings.title': 'E-faktury (Wietnam)',
    'einvSettings.open': 'Zmień wzór lub serię…',
    'einvSettings.read.none': 'Nie ma jeszcze wzoru ani serii. Jeśli wystawiasz e-faktury, poda je dostawca: wpisz je tutaj, zanim zaczniesz.',
    'einvSettings.read.noneOn': 'Nie ma jeszcze wzoru ani serii. E-fakturowanie jest włączone, ale faktur nie da się wystawić, dopóki nie zostaną ustawione.',
    'einvSettings.read.templateOnly': 'Wzór (mẫu số) {template}, jeszcze bez serii: faktury nie wydrukują symbolu, dopóki seria nie zostanie ustawiona.',
    'einvSettings.read.templateOnlyOn': 'Wzór (mẫu số) {template}, jeszcze bez serii. E-fakturowanie jest włączone, ale faktur nie da się wystawić, dopóki seria nie zostanie ustawiona.',
    'einvSettings.read.seriesOnly': 'Seria (ký hiệu) {series}, jeszcze bez wzoru: faktury nie wydrukują symbolu, dopóki wzór (mẫu số) nie zostanie ustawiony.',
    'einvSettings.read.seriesOnlyOn': 'Seria (ký hiệu) {series}, jeszcze bez wzoru. E-fakturowanie jest włączone, ale faktur nie da się wystawić, dopóki wzór (mẫu số) nie zostanie ustawiony.',
    'einvSettings.read.pair': 'Wzór (mẫu số) {template}, seria (ký hiệu) {series}: faktury drukują {symbol}.',
    'einvSettings.read.pairYear': 'Wzór (mẫu số) {template}, seria (ký hiệu) {series}: faktury z datą w {year} drukują {symbol}.',
    'einvSettings.read.pairYearNext': 'Wzór (mẫu số) {template}, seria (ký hiệu) {series}: faktury z datą w {year} drukują {symbol}; od 1 stycznia {next}.',
    'einvSettings.read.stored': 'Wzór (mẫu số) {template}, seria (ký hiệu) {series}.',
    'einvSettings.read.hasYearRead': 'Seria jest zapisana jako {stored}, z rokiem w środku. Pacioli bierze teraz rok z daty każdej faktury, więc czyta ją jako {read}. Zapis tutaj zapisze {read}.',
    'einvSettings.read.hasYearPlain': 'Seria jest zapisana jako {stored}, z rokiem w środku. Pacioli bierze teraz rok z daty każdej faktury. Zapis tutaj zapisze ją bez roku.',
    'einvSettings.read.on': 'E-fakturowanie jest włączone.',
    'einvSettings.read.onBroken': 'E-fakturowanie jest włączone, ale faktur nie da się wystawić, dopóki wzór i seria nie zostaną poprawione.',
    'einvSettings.read.off': 'E-fakturowanie nie jest jeszcze włączone. Dostawcę i dzień rozpoczęcia ustala się z dostawcą, nie tutaj.',
    'einvSettings.onChange': 'E-fakturowanie jest włączone. Faktury sprzedaży zaksięgowane od teraz drukują nowy wzór i serię, z własnym rokiem. Już zaksięgowane zachowują {now}, także te, które wciąż czekają na wystawienie. Faktura zatwierdzona, ale jeszcze nie zaksięgowana, dostaje nową serię i musi zostać zatwierdzona ponownie, zanim zostanie zaksięgowana.',
    'einvSettings.onChangeFirst': 'E-fakturowanie jest włączone. Faktury sprzedaży zaksięgowane od teraz drukują nowy wzór i serię, z własnym rokiem. Faktura zatwierdzona, ale jeszcze nie zaksięgowana, dostaje nową serię i musi zostać zatwierdzona ponownie, zanim zostanie zaksięgowana.',
    'einvSettings.heldStay': 'Faktury już zaksięgowane bez symbolu nie zostaną przez to wystawione: strona E-faktury je wymienia, wraz z tym, co zrobić.',
    'einvSettings.fault.template': 'Wzór to jedna cyfra od 1 do 9; „{template}” nią nie jest.',
    'einvSettings.fault.seriesLength': 'Seria ma cztery znaki bez roku, np. CTAA, albo sześć z dwiema cyframi roku po pierwszej literze, np. C26TAA; „{series}” nie jest żadną z nich.',
    'einvSettings.fault.templateDigit': 'Seria „{series}” zaczyna się od {digit}, ale wzór to {template}. Wpisz serię bez wzoru i roku (np. CTAA) albo sprawdź oba u dostawcy.',
    'einvSettings.form.template': 'Wzór (mẫu số)',
    'einvSettings.form.templateHelp': 'Jedna cyfra od 1 do 9, tak jak podaje dostawca.',
    'einvSettings.form.series': 'Seria (ký hiệu), bez roku',
    'einvSettings.form.seriesHelp': 'Tak jak podaje dostawca, bez roku: np. CTAA. Wpisana z rokiem (C26TAA lub 1C26TAA) zostaje zapisana jako CTAA. Każda faktura drukuje wzór, a po nim serię z rokiem tej faktury: 1C26TAA w 2026, 1C27TAA w 2027.',
    'einvSettings.form.clearOff': 'Zostaw oba pola puste, aby je wyczyścić.',
    'einvSettings.form.bothNeededOn': 'Gdy e-fakturowanie jest włączone, potrzebne są oba.',
    'einvSettings.form.save': 'Zapisz wzór i serię',
    'einvSettings.form.cancel': 'Anuluj',
    'einvSettings.saved.off': 'Zapisano: wzór {template}, seria {series}; faktury z datą w {year} drukują {symbol}. Zarejestrowano jako {id}.',
    'einvSettings.saved.on': 'Zapisano: wzór {template}, seria {series}. Faktury sprzedaży zaksięgowane od teraz z datą w {year} drukują {symbol}. Zarejestrowano jako {id}.',
    'einvSettings.saved.storedAs': 'Zapisano: wzór {template}, seria zapisana jako {stored}, bez roku; każda faktura dodaje swój ({symbol} w {year}). Zarejestrowano jako {id}.',
    'einvSettings.saved.cleared': 'Wzór i seria są wyczyszczone: faktury nie drukują symbolu, dopóki nie zostaną ustawione ponownie. Zarejestrowano jako {id}.',
    'einvSettings.saved.templateOnly': 'Zapisano: wzór {template}, bez serii: faktury nie drukują symbolu, dopóki seria nie zostanie ustawiona. Zarejestrowano jako {id}.',
    'einvSettings.saved.seriesOnly': 'Zapisano: seria {series}, bez wzoru: faktury nie drukują symbolu, dopóki wzór nie zostanie ustawiony. Zarejestrowano jako {id}.',
    'einvSettings.refused.templateMissing': 'Wzór (mẫu số) nie może być pusty, gdy e-fakturowanie jest włączone. To jedna cyfra od 1 do 9, od dostawcy.',
    'einvSettings.refused.seriesMissing': 'Seria (ký hiệu) nie może być pusta, gdy e-fakturowanie jest włączone. Wpisz serię od dostawcy, bez roku, np. CTAA.',
    'einvSettings.refused.bothMissing': 'Wzór (mẫu số) i seria (ký hiệu) nie mogą być puste, gdy e-fakturowanie jest włączone. Wpisz jednocyfrowy wzór i serię bez roku, np. 1 i CTAA.',
    'einvSettings.refused.templateInvalid': 'Wzór (mẫu số) to jedna cyfra od 1 do 9; „{template}” nią nie jest.',
    'einvSettings.refused.templateDigit': 'Seria „{series}” zaczyna się od {digit}, ale wzór to {template}. Wpisz serię bez wzoru i roku (np. CTAA) albo sprawdź oba u dostawcy.',
    'einvSettings.refused.seriesLength': 'Seria (ký hiệu) ma cztery znaki bez roku, np. CTAA, albo sześć z dwiema cyframi roku po pierwszej literze, np. C26TAA (zapisywana jako CTAA); „{series}” nie jest żadną z nich.',
    'einvSettings.refused.copySeries': 'Skopiuj serię od dostawcy.',
    'einvSettings.refused.notAvailable': 'Ustawienia e-faktur są dla firmy w Wietnamie.',
    'einvSettings.refused.nothing': 'Nic nie zostało zapisane.',
    'einvSettings.series.first': 'Seria (ký hiệu) zaczyna się od C lub K: C dla faktur z kodem urzędu skarbowego, K bez niego.',
    'einvSettings.series.firstIs': '„{series}” zaczyna się od {letter}.',
    'einvSettings.series.kind': 'Litera po roku to rodzaj faktury, jedna z T, D, L, M, N, B, G, H, X, F.',
    'einvSettings.series.kindIs': '„{series}” ma {letter}.',
    'einvSettings.series.kindIsSecond': '„{series}” ma {letter}, drugą literę.',
    'einvSettings.series.letters': 'Dwa ostatnie znaki to litery wybrane przez sprzedawcę (YY, gdy nie są potrzebne).',
    'einvSettings.series.lettersIs': '„{series}” kończy się na {letter}.',
    'einvSettings.series.cite': '(okólnik 91/2026 art. 4 i załącznik I)',
    'einvSettings.preview.storedAsYear': 'Zostanie zapisana jako {stored}, bez roku: każda faktura dodaje własny rok.',
    'einvSettings.preview.storedAs': 'Zostanie zapisana jako {stored}.',
    'einvSettings.preview.refused': 'Zapisanie tej pary zostałoby odrzucone.',
    'einvSettings.preview.same': 'To zapisany już szablon i seria ({template} i {series}): zapis niczego nie zmieni.',
    'einvSettings.preview.symbol': 'Faktury z datą w {year} r. będą miały symbol {symbol}.',
    'einvSettings.preview.symbolNext': 'Faktury z datą w {year} r. będą miały symbol {symbol}; od 1 stycznia: {next}.',
    'einvSettings.preview.readSame': 'Seria zapisana jako {stored}, odczytywana jako {read}: faktury już mają symbol {symbol}. Zapisanie przechowa {read} i nie zmieni symbolu na fakturach.',
    'einvSettings.preview.noSeries': 'Brak serii: faktury nie mają symbolu, dopóki nie zostanie ustawiona.',
    'einvSettings.preview.noTemplate': 'Brak szablonu: faktury nie mają symbolu, dopóki nie zostanie ustawiony.',
    'einvSettings.preview.nothingYet': 'Nic nie zostało jeszcze zapisane.',
    // issue 120 SG5: a Singapore company's UEN and GST registration number.
    'sgIds.title': 'UEN i numer rejestracji GST (Singapur)',
    'sgIds.uen': 'UEN',
    'sgIds.uenHelp':
      'Unikalny numer podmiotu (Unique Entity Number) firmy, nadany przez ACRA.',
    'sgIds.gst': 'Numer rejestracji GST',
    'sgIds.gstHelp':
      'Często taki sam jak UEN. Zostaw puste, jeśli firma nie jest zarejestrowana do GST.',
    'sgIds.warn.SG_UEN_SHAPE':
      'Zapisano, ale to nie wygląda na UEN: ma on 9 lub 10 liter i cyfr i kończy się literą, np. 201888888A. Sprawdź go w rejestrze ACRA BizFile firmy.',
    'sgIds.warn.SG_GST_NUMBER_SHAPE':
      'Zapisano, ale to nie wygląda na numer rejestracji GST: zwykle jest to UEN firmy albo numer taki jak M21234567K. Sprawdź pismo firmy o rejestracji GST.',
    // issue 120 sweep-3b (Product/UX g3 S10e): a stored value's warning, at
    // any time; "Zapisano, ale" follows a save only.
    'sgIds.warnStored.SG_UEN_SHAPE':
      'To nie wygląda na UEN: ma on 9 lub 10 liter i cyfr i kończy się literą, np. 201888888A. Sprawdź go w rejestrze ACRA BizFile firmy.',
    'sgIds.warnStored.SG_GST_NUMBER_SHAPE':
      'To nie wygląda na numer rejestracji GST: zwykle jest to UEN firmy albo numer taki jak M21234567K. Sprawdź pismo firmy o rejestracji GST.',
    'sgIds.save': 'Zapisz',
    'sgIds.saved': 'Zapisano. Zarejestrowano jako {id}.',
    'sgIds.unchanged': 'Nic się nie zmieniło: to są już zapisane numery.',
    'sgIds.notSet': 'Nie podano',
    // issue 120, the sweep after SG5 (Product/UX): a field of only dashes or
    // spaces, and the Settings log row.
    'sgIds.blankUen':
      'Wpisz UEN, np. 201888888A, albo zostaw pole puste, aby je wyczyścić.',
    'sgIds.blankGst':
      'Wpisz numer rejestracji GST, np. M21234567K, albo zostaw pole puste, aby je wyczyścić.',
    'sgIds.log.change': '{what}: {before} → {after}',
    'sgIds.log.noChange': 'UEN i numer rejestracji GST: bez zmian',
    'sgGst.option': '{code} - {desc}',
    'sgGst.desc.SR': 'Dostawy opodatkowane stawką podstawową (9%)',
    'sgGst.desc.ZR': 'Dostawy opodatkowane stawką zerową',
    'sgGst.desc.ES33': 'Dostawy zwolnione na podstawie przepisu 33',
    'sgGst.desc.ESN33': 'Dostawy zwolnione poza przepisem 33',
    'sgGst.desc.OS': 'Dostawy poza zakresem GST',
    'sgGst.desc.TX': 'Zakupy opodatkowane stawką podstawową (9%), związane z dostawami opodatkowanymi',
    'sgGst.desc.ZP': 'Zakupy opodatkowane stawką zerową od dostawców zarejestrowanych jako podatnicy GST',
    'sgGst.desc.EP': 'Zakupy zwolnione',
    'sgGst.desc.OP': 'Zakupy poza zakresem GST',
    'sgGst.desc.NR': 'Zakupy od dostawców niezarejestrowanych jako podatnicy GST',
    'sgGst.desc.SRLVG': 'Importowane towary o niskiej wartości dla nabywców niezarejestrowanych jako podatnicy GST (9%)',
    'sgGst.desc.SRCA-S': 'Towary objęte rozliczeniem przez nabywcę: GST rozlicza nabywca',
    'sgGst.desc.ME': 'Import z zawieszonym GST (program MES lub inny zatwierdzony program)',
    'sgGst.desc.TXCA':
      'Towary kupione z rozliczeniem przez nabywcę: rozliczasz GST i odliczasz go (9%)',
    'sgGst.desc.TXRC-TS':
      'Importowane usługi i towary o niskiej wartości z odwrotnym obciążeniem: rozliczasz GST i odliczasz go (9%)',
    'sgGst.refuse.otherSide.sale': '{code} to kod dla zakupów. Na fakturze sprzedaży użyj SR, ZR, ES33, ESN33, OS, SRLVG lub SRCA-S. Nic nie zapisano.',
    'sgGst.refuse.otherSide.purchase':
      '{code} to kod dla sprzedaży. Na fakturze zakupu użyj TX, ZP, EP, OP, NR, ME, TXCA lub TXRC-TS. Nic nie zapisano.',
    'sgGst.refuse.notRegisteredTwoSided':
      '{code} jest dla firmy zarejestrowanej jako podatnik GST: rozliczasz GST i odliczasz go. Ta firma nie ma numeru rejestracji GST w Ustawieniach: najpierw go dodaj, jeśli firma jest zarejestrowana, albo zostaw wiersz bez kodu GST. Nic nie zapisano.',
    'sgGst.refuse.notRegistered': '{code} nalicza GST, a ta firma nie ma numeru rejestracji GST w Ustawieniach. Zostaw wiersz bez kodu GST albo dodaj numer w Ustawieniach, jeśli firma jest zarejestrowana. Nic nie zapisano.',
    'einv.symbolCheckOwner': 'Sprawdź wzór i serię u dostawcy, zanim faktury zostaną zatwierdzone.',
    'einv.sandbox': 'To konto testowe dostawcy: nic, co tu wystawiono, nie jest prawdziwą fakturą.',
    'einv.counts': 'E-faktury według stanu',
    'einv.all': 'Wszystkie',
    'einv.from': 'Od',
    'einv.to': 'Do',
    'einv.fromAfterTo': 'Data „Do” jest wcześniejsza niż „Od”.',
    'einv.none': 'Żadna faktura sprzedaży nie ma jeszcze e-faktury.',
    'einv.noneInState': 'Brak e-faktur w tym stanie w tych datach.',
    'einv.truncated': 'Pokazano pierwsze {shown} z {total}. Zawęź daty, by zobaczyć resztę.',
    'einv.missing': 'Faktura sprzedaży, której nie ma na liście, nie jest wystawiana przez Pacioli: szkic, faktura anulowana, korekta, sprzedaż z kasy, z datą sprzed rozpoczęcia e-fakturowania, zatwierdzona, zanim objęło ją e-fakturowanie, albo wystawiona gdzie indziej. Jej własna strona mówi dlaczego.',
    'einv.col.invoice': 'Faktura',
    'einv.col.date': 'Data',
    'einv.col.customer': 'Klient',
    'einv.col.total': 'Razem',
    'einv.col.state': 'Stan',
    'einv.state.issued': 'Wystawiona',
    'einv.state.awaiting-code': 'Wystawiona, czeka na kod urzędu',
    'einv.state.queued': 'W kolejce',
    'einv.state.sending': 'Wysyłana',
    'einv.state.refused': 'Odrzucona',
    'einv.state.unknown': 'Nieznany wynik',
    'einv.state.not-queued-yet': 'Następna w kolejce',
    'einv.state.not-issued': 'Niewystawiana',
    'einv.stateHelp.issued': 'Dostawca ją wystawił, a urząd skarbowy nadał jej kod.',
    'einv.stateHelp.awaiting-code': 'Dostawca ją wystawił; kod urzędu jeszcze nie wrócił. Pacioli sprawdza ponownie sam i nigdy nie wysyła jej dwa razy.',
    'einv.stateHelp.queued': 'Zatwierdzona i zaksięgowana; trafi do dostawcy w ciągu minuty.',
    'einv.stateHelp.sending': 'Właśnie wysyłana do dostawcy.',
    'einv.stateHelp.refused': 'Zatwierdzona i zaksięgowana, ale niewystawiona: dostawca ją odrzucił.',
    'einv.stateHelp.unknown': 'Zatwierdzona i zaksięgowana, ale Pacioli nie wie, czy dostawca ją wystawił (nie przyszła odpowiedź). Nie jest wysyłana ponownie sama.',
    'einv.stateHelp.not-queued-yet': 'Zatwierdzona i zaksięgowana; następny przebieg, w ciągu minuty, doda ją do kolejki.',
    'einv.stateHelp.not-issued': 'Pacioli nie wystawia e-faktury dla tej faktury.',
    'einv.reason.einvoicing-off': 'E-fakturowanie jest wyłączone dla tej firmy.',
    'einv.reason.draft': 'To szkic. Po zatwierdzeniu i zaksięgowaniu zostanie wystawiona.',
    'einv.reason.cancelled': 'Została anulowana w księgach.',
    'einv.reason.no-date': 'Nie ma daty.',
    'einv.reason.before-einvoice-from': 'Ma datę sprzed dnia rozpoczęcia e-fakturowania. Wystaw ją w programie dostawcy.',
    'einv.reason.till-sale': 'To sprzedaż z kasy. Pacioli nie wystawia jeszcze e-faktur z kasy.',
    'einv.reason.paid-in-points': 'Część zapłacono punktami lojalnościowymi. Czy punkty zmniejszają kwotę e-faktury, to pytanie do księgowego, więc Pacioli jej nie wystawia. Wystaw ją w programie dostawcy zgodnie z jego wskazówkami.',
    'einv.reason.has-series': 'Ma już serię lub numer e-faktury: wystawiono ją gdzie indziej (zaimportowana).',
    'einv.reason.not-signed': 'Zatwierdzono ją, zanim objęło ją e-fakturowanie, więc zatwierdzenie nie obejmowało e-faktury. Wystaw ją w programie dostawcy.',
    'einv.reason.no-symbol': 'Nie wystawiono: gdy ją zatwierdzono, jej wzór i seria e-faktury nie dawały symbolu (okólnik 91/2026 art. 4).',
    'einv.noSymbol.rule': 'okólnik 91/2026 art. 4: jednocyfrowy wzór, a po nim seria z rokiem każdej faktury, np. 1 i CTAA: 1C27TAA w 2027',
    'einv.reason.original-not-issued-here': 'To faktura korygująca do faktury, której Pacioli nie wystawił. Wystaw e-fakturę korygującą w programie dostawcy.',
    'einv.reason.original-pending': 'To faktura korygująca zaksięgowana, gdy faktura pierwotna była jeszcze wystawiana, zanim Pacioli zaczął wystawiać e-faktury korygujące. Wystaw ją w programie dostawcy.',
    'einv.reason.original-refused': 'To faktura korygująca zaksięgowana, gdy dostawca odrzucił fakturę pierwotną, więc nie ma czego korygować. Anuluj fakturę korygującą, wystaw fakturę pierwotną, a potem utwórz fakturę korygującą ponownie.',
    'einv.reasonAdjusting.not-signed': 'To faktura korygująca zaksięgowana, zanim Pacioli zaczął wystawiać e-faktury korygujące, więc jej zatwierdzenie nie obejmowało żadnej. Wystaw e-fakturę korygującą w programie dostawcy.',
    'einv.code.PACIOLI_NO_PROVIDER': 'Nic nie wysłano: dostawca e-faktur firmy nie jest zainstalowany w Pacioli.',
    'einv.code.PACIOLI_NO_CREDENTIALS': 'Nic nie wysłano: konto dostawcy nie jest ustawione. Zapisz nazwę użytkownika i hasło dostawcy w sekretach RealTimeX dla tej firmy jako {user} i {password}, a potem ponów.',
    'einv.code.PACIOLI_NOT_POSTED': 'Nic nie wysłano: faktura nie jest już zaksięgowana.',
    'einv.code.PACIOLI_SERIES_REFUSED': 'Nic nie wysłano: fakturę zatwierdzono z serią, którą dzisiejsze kontrole odrzucają. Anuluj ją i wystaw ponownie z serią z Ustawień.',
    'einv.providerSaid': 'Dostawca odpowiedział:',
    'einv.refusedTodo': 'Co zrobić: jeśli dostawca pisze o koncie lub połączeniu, popraw to i ponów. Jeśli chodzi o ustawienia e-faktur firmy (serię lub wzór), popraw je, a potem anuluj fakturę w księgach i przygotuj ją ponownie: ponowienie wysyła to, co zatwierdzono. Jeśli chodzi o samą fakturę (np. błędny NIP nabywcy), anuluj ją w księgach (nic nie wystawiono) i przygotuj ponownie z poprawnymi danymi.',
    'einv.unknownTodo': 'Gdy ponowisz, Pacioli najpierw zapyta dostawcę, czy ma tę fakturę, i wyśle ją tylko, jeśli nie: nigdy nie zostanie wystawiona dwa razy.',
    'einv.cancelledNoRetry': 'Ta faktura została anulowana w księgach, więc nie ma czego wystawiać ani ponawiać.',
    'einv.adjusts': 'E-faktura korygująca do',
    'einv.waitingFor': 'Czeka na e-fakturę {invoice}: ta trafi do dostawcy, gdy tamta zostanie wystawiona. Jeśli tamtą odrzucono lub jej los jest nieznany, otwórz ją (link powyżej) i najpierw ponów.',
    'einv.adjustedBy': 'Skorygowana przez',
    'einv.list.adjusts': 'Koryguje {invoice}',
    'einv.list.waiting': 'Czeka na {invoice}',
    'einv.series': 'Seria',
    'einv.number': 'Numer',
    'einv.issuedAt': 'Data wystawienia',
    'einv.lookupCode': 'Kod wyszukiwania',
    'einv.authorityCode': 'Kod urzędu skarbowego',
    'einv.authorityCodeWaiting': 'Jeszcze nie wrócił',
    'einv.provider': 'Dostawca',
    'einv.attempts': 'Wysyłki',
    'einv.invoiceFacts': 'Faktura',
    'einv.events': 'Co się działo',
    'einv.event.queued': 'Dodana do kolejki',
    'einv.event.sending': 'Wysłana do dostawcy',
    'einv.event.looking-up': 'Zapytano dostawcę, czy ją ma',
    'einv.event.issued': 'Wystawiona',
    'einv.event.awaiting-code': 'Wystawiona; kod urzędu w drodze',
    'einv.event.authority-code': 'Przyszedł kod urzędu',
    'einv.event.refused': 'Odrzucona przez dostawcę',
    'einv.event.unknown': 'Brak odpowiedzi: wynik nieznany',
    'einv.event.not-found': 'Dostawca jej nie ma',
    'einv.event.not-sent': 'Niewysłana',
    'einv.event.interrupted': 'Przerwana (serwer zatrzymał się w trakcie wysyłki)',
    'einv.event.retry': 'Ponowiona przez właściciela',
    'einv.retry.title': 'Ponów',
    'einv.retry.what': 'Dodaje ją ponownie do kolejki. Pacioli najpierw pyta dostawcę, czy już ma tę fakturę, i wysyła ją tylko, jeśli nie. Twoje imię i powód są zapisywane.',
    'einv.retry.reasonRequired': 'Podaj powód ponowienia.',
    'einv.retry.send': 'Ponów e-fakturę',
    'einv.card.title': 'E-faktura',
    'einv.card.open': 'Otwórz e-fakturę',
    'vatReturn.title': 'Deklaracja VAT 01/GTGT',
    'vatReturn.preview': 'Podgląd: wietnamski księgowy musi to sprawdzić przed użyciem. Pacioli nigdy nie składa ani nie wysyła deklaracji podatkowej.',
    'vatReturn.declares': 'Rozliczenie',
    'vatReturn.monthly': 'Miesięczne',
    'vatReturn.quarterly': 'Kwartalne',
    'vatReturn.year': 'Rok',
    'vatReturn.month': 'Miesiąc',
    'vatReturn.quarter': 'Kwartał',
    'vatReturn.quarterN': 'Kwartał {n}',
    'vatReturn.print': 'Drukuj (lub zapisz jako PDF)',
    'vatReturn.refused.beforeForm': 'Ten okres jest sprzed lipca 2026. Deklaracja za niego ma wzór sprzed okólnika 89/2026, którego Pacioli nie sprawdził z tekstem, więc jej nie podaje. Wybierz okres od lipca 2026.',
    'vatReturn.refused.notByDeduction': 'Grupa podatkowa {group} płaci VAT jako procent przychodu, więc ta firma nie składa 01/GTGT, deklaracji metody odliczeń. Składa 04/GTGT (nazwa formularza to wersja wstępna do potwierdzenia przez księgowego), której Pacioli jeszcze nie przygotowuje.',
    'vatReturn.refused.household': 'Gospodarstwo domowe prowadzące działalność nie stosuje metody odliczeń, więc nie składa 01/GTGT. Deklaruje VAT na formularzu 01/CNKD (nazwa formularza to wersja wstępna do potwierdzenia przez księgowego).',
    'vatReturn.refused.landlord': 'Osoba wynajmująca nie stosuje metody odliczeń, więc nie składa 01/GTGT. VAT od czynszu deklaruje się na 01/BĐS, na stronie Najem i podatki.',
    'vatReturn.vatInCost': '{amount} VAT dotyczy zakupów z dni, w których firma nie mogła go odliczyć. Jest ujęty w ich koszcie, więc nie ma go w [24] ani [25]. Ich wartość bez VAT jest w [23].',
    'vatReturn.percentDays': 'Od {from} do {to} firma była w grupie podatkowej {group}, która płaci VAT jako procent przychodu. Kwoty w tej deklaracji obejmują te dni.',
    'vatReturn.percentDaysAsk': 'Zanim użyjesz tej deklaracji, zapytaj księgowego, jak je rozliczyć.',
    'vatReturn.refused.notVietnam': 'Deklaracja VAT 01/GTGT jest dla wietnamskiej firmy, której plan kont ma konta 1331 i 33311 (okólnik 133 lub okólnik 99).',
    'vatReturn.notTheirs.microNoGroup': 'Do tego okresu nie ma zastosowania żadna grupa podatkowa: grupy 1 i 2 płacą VAT jako procent przychodu (04/GTGT), grupy 3 i 4 metodą odliczeń (01/GTGT, odczytywana tutaj). Nazwy formularzy to wersja wstępna do potwierdzenia przez księgowego.',
    'vatReturn.notTheirs.microRecorded': 'Do tego okresu nie ma zastosowania żadna grupa podatkowa: grupa podatkowa {group} jest zapisana i ma zastosowanie od {date}. Grupy 1 i 2 płacą VAT jako procent przychodu (04/GTGT), grupy 3 i 4 metodą odliczeń (01/GTGT, odczytywana tutaj). Nazwy formularzy to wersja wstępna do potwierdzenia przez księgowego.',
    'vatReturn.notTheirs.microPercent': 'Grupa podatkowa {group} płaci VAT jako procent przychodu, więc ta firma składa 04/GTGT, nie 01/GTGT (nazwa formularza to wersja wstępna do potwierdzenia przez księgowego). Ta strona odczytuje 01/GTGT, deklarację metody odliczeń.',
    'vatReturn.notTheirs.household': 'Gospodarstwo domowe prowadzące działalność nie składa 01/GTGT: deklaruje VAT na formularzu 01/CNKD (nazwa formularza to wersja wstępna do potwierdzenia przez księgowego). Ta strona odczytuje 01/GTGT, deklarację metody odliczeń.',
    'vatReturn.ticked': 'Tak (zaznaczone)',
    'vatReturn.notTicked': 'Nie',
    'vatReturn.vndFrom': "W VND, z każdego dokumentu: {asEntered} wpisanych w VND, {converted} przeliczonych po ich własnych kursach.",
    'vatReturn.rateChanged': "{document}: kurs VND wynosił {old} ({oldSource}); teraz {rate} ({source}).",
    'vatReturn.ledgerCurrency': "Uzgodnienie księgi w {currency}: zaksięgowane faktury porównane z księgą. Deklaracja powyżej jest w VND.",
    'vatReturn.col.postedInvoices': "Zaksięgowane faktury",
    "vatReturn.notFilled.23": "VAT zagranicznych wykonawców nie jest uwzględniony bez ich danych. Poproś agenta lub księgowego o przygotowanie go z każdego dokumentu płatności w VND.",
    'vatReturn.notFilled.22': "wynosi 0 w tym podglądzie. Poproś księgowego o kwotę przeniesioną z ostatniej złożonej deklaracji, a potem poproś agenta o uwzględnienie jej w podglądzie.",
    'vatReturn.refused.missingRates': "Te dokumenty ({count}) wymagają kursów VND: {documents}. Zapisz kurs i jego źródło dla każdego dokumentu przez set_vnd_rates, a potem otwórz deklarację ponownie.",
    'vatReturn.missingRates.fact.one': "Ten dokument ({count}) nie ma jeszcze kursu VND. Nie można wyświetlić deklaracji.",
    'vatReturn.missingRates.fact.few': "Te dokumenty ({count}) nie mają jeszcze kursów VND. Nie można wyświetlić deklaracji.",
    'vatReturn.missingRates.fact.many': "Te dokumenty ({count}) nie mają jeszcze kursów VND. Nie można wyświetlić deklaracji.",
    'vatReturn.missingRates.fact.other': "Te dokumenty ({count}) nie mają jeszcze kursów VND. Nie można wyświetlić deklaracji.",
    'vatReturn.missingRates.owner': "Zapisz kurs VND każdego dokumentu, a potem otwórz deklarację ponownie. Może to też zrobić Twój agent.",
    'vatReturn.missingRates.more.one': "i jeszcze {count} dokument",
    'vatReturn.missingRates.more.few': "i jeszcze {count} dokumenty",
    'vatReturn.missingRates.more.many': "i jeszcze {count} dokumentów",
    'vatReturn.missingRates.more.other': "i jeszcze {count} dokumentu",
    'vatReturn.period': '{declares}, {from} – {to}, w {currency}',
    'vatReturn.col.indicator': 'Pozycja',
    'vatReturn.col.label': 'Treść',
    'vatReturn.col.value': 'Kwota',
    'vatReturn.source.ledger': 'Z księgi (1331 minus 33311 w dniu przed okresem)',
    'vatReturn.source.ledger.owner': 'Z twoich ksiąg, z dnia przed okresem',
    'vatReturn.source.stated': 'Jak podano',
    'vatReturn.source.statedOver': 'Jak podano (księga daje {amount})',
    'vatReturn.secondary': 'Źródło wtórne',
    'vatReturn.secondaryTitle': 'Pozycje ze źródła wtórnego',
    'vatReturn.secondaryWhy': '{lines} obejmują sprzedaż według stawki 8% (netto {net}, VAT {vat}) z obniżonym podatkiem: wzór nie ma pozycji 8%. To ujęcie opiera się na źródle wtórnym (poradnik praktyczny), nie na podpisanym tekście: sprawdź je.',
    'vatReturn.notFilledTitle': 'Czego księgi nie mówią (niewypełnione)',
    'vatReturn.notFilled.23a.owner': 'Import: księgi nie oznaczają zakupu z importu. VAT zapłacony przy imporcie nie jest na żadnej fakturze zakupu, więc porównanie z księgami pokazuje różnicę.',
    'vatReturn.notFilled.23a': 'Import: księgi nie oznaczają zakupu z importu, a VAT zapłacony przy imporcie (33312) nie jest na żadnej fakturze zakupu, więc widać go jako różnicę w księdze na 1331.',
    'vatReturn.notFilled.32b': 'Sprzedaż nieliczona do podstawy VAT (uwaga 3): księgi jej nie wyodrębniają, więc 0 w [27].',
    'vatReturn.notFilled.34a': 'Sprzedaż poza zakresem ustawy o VAT (uwaga 4): księgi jej nie wyodrębniają, więc 0 w [34].',
    'vatReturn.ledgerTitle': 'Uzgodnienie z księgą',
    'vatReturn.ledgerTitle.owner': 'Czy zgadza się z twoimi księgami?',
    'vatReturn.ties': 'Zgodne z księgą',
    'vatReturn.ties.owner': 'Zgadza się z twoimi księgami',
    'vatReturn.differs': 'Różni się od księgi',
    'vatReturn.differs.owner': 'Różni się od twoich ksiąg',
    'vatReturn.col.account': 'Konto · pozycja',
    'vatReturn.col.ledger': 'Księga',
    'vatReturn.col.declared': 'Deklaracja',
    'vatReturn.col.difference': 'Różnica',
    'vatReturn.differencesTitle': 'Zapisy tworzące różnicę (nie faktura z rejestrów VAT)',
    'vatReturn.difference': '33311 {output}, 1331 {input}',
    'vatReturn.settlementsTitle': 'Rozliczenia VAT, pominięte',
    'vatReturn.settlement.offset': 'potrącenie 1331 z 33311',
    'vatReturn.settlement.payment': 'zapłata VAT',
    'vatReturn.issuesTitle': 'Do sprawdzenia',
    'vatReturn.issue.noCategory': 'Faktury sprzedaży bez kategorii VAT, {net}: pominięte we wszystkich pozycjach. Nadaj każdej kategorię (VAT-…-OUT) albo zapytaj księgowego, do której pozycji należy.',
    'vatReturn.formula.positive': 'podane jako kwota dodatnia',
    'vatReturn.notOver': 'Ten okres kończy się {date}; liczby mogą się jeszcze zmienić.',
    'vatReturn.issue.BILLS_ON_SALES_VAT':
      'Te faktury zakupu księgują VAT naliczony na {account}, więc [24] i [25] są za niskie o {vat}, a [23] za wysokie o {vat}. Jeśli ta deklaracja nie jest jeszcze złożona, zleć anulowanie każdej z nich i ponowne ujęcie z podatkiem zakupu. Jeśli któraś jest zapłacona, najpierw anuluje się jej płatności, a potem ujmuje je ponownie. Jeśli deklaracja jest złożona albo miesiąc zamknięty, zapytaj księgowego, zanim cokolwiek zmienisz.',
    'vatReturn.issue.BILLS_ON_SALES_VAT.notes':
      'Te korekty zakupu księgują VAT naliczony na {account}, więc [24] i [25] są za wysokie o {vat}, a [23] za niskie o {vat}. Dotyczą faktur z innego okresu z tym samym podatkiem, więc zapytaj księgowego, zanim cokolwiek zmienisz.',
    'vatReturn.issue.BILLS_VAT_NOT_READ':
      'Te faktury zakupu księgują VAT naliczony na {account}, którego ta deklaracja nie czyta, więc [24] i [25] są za niskie o {vat}, a [23] za wysokie o {vat}. W księgach są poprawne, więc ich nie anuluj. Popraw pola [23], [24] i [25] z księgowym przed złożeniem.',
    'vatReturn.issue.BILLS_VAT_NOT_READ.notes':
      'Te korekty zakupu księgują VAT naliczony na {account}, którego ta deklaracja nie czyta, więc [24] i [25] są za wysokie o {vat}, a [23] za niskie o {vat}. W księgach są poprawne, więc ich nie anuluj. Popraw pola [23], [24] i [25] z księgowym przed złożeniem.',
    'vatReturn.issue.BILLS_VAT_HELD':
      'Te faktury zakupu wstrzymują VAT naliczony na {account} do czasu zapłaty: {vat}. Ta deklaracja liczy go w [23], a nie w [24] i [25], ani teraz, ani po zapłacie. Zapytaj księgowego, do której deklaracji należy, i popraw pola [23], [24] i [25] przed złożeniem.',
    'vatReturn.issue.BILLS_VAT_HELD.notes':
      'Te korekty zakupu zmniejszają VAT naliczony wstrzymany na {account}: {vat}. Ta deklaracja odejmuje go od [23], a nie od [24] i [25]. Zapytaj księgowego, do której deklaracji należy, i popraw pola [23], [24] i [25] przed złożeniem.',
    'vatReturn.issue.SALES_ON_PURCHASE_VAT':
      'Te faktury sprzedaży księgują VAT należny na {account}, więc ta deklaracja je pomija: {net} przed podatkiem i {vat} VAT. Jeśli nie jest jeszcze złożona i nie wystawiono dla nich e-faktury, zleć ich anulowanie i ponowne ujęcie z podatkiem sprzedaży. Jeśli któraś jest zapłacona, najpierw anuluje się jej płatności, a potem ujmuje je ponownie. Jeśli deklaracja jest złożona, miesiąc zamknięty albo wystawiono e-fakturę, zapytaj księgowego, zanim złożysz deklarację lub cokolwiek zmienisz.',
    'vatReturn.issue.SALES_ON_PURCHASE_VAT.notes':
      'Te korekty sprzedaży księgują VAT należny na {account}, więc ta deklaracja ich nie odejmuje: {net} przed podatkiem i {vat} VAT. Dotyczą sprzedaży z innego okresu z tym samym podatkiem, więc zapytaj księgowego, zanim cokolwiek zmienisz.',
    'vatReturn.issue.SALES_ON_PURCHASE_VAT_COUNTED':
      'Te faktury sprzedaży księgują VAT należny na {account}, więc [28] jest za niskie o {vat}, a sprzedaż przed podatkiem, [30] lub [32], za wysoka o {vat}. Jeśli ta deklaracja nie jest jeszcze złożona i nie wystawiono dla nich e-faktury, zleć ich anulowanie i ponowne ujęcie z podatkiem sprzedaży. Jeśli któraś jest zapłacona, najpierw anuluje się jej płatności, a potem ujmuje je ponownie. Jeśli deklaracja jest złożona, miesiąc zamknięty albo wystawiono e-fakturę, zapytaj księgowego, zanim złożysz deklarację lub cokolwiek zmienisz.',
    'vatReturn.issue.SALES_ON_PURCHASE_VAT_COUNTED.notes':
      'Te korekty sprzedaży księgują VAT należny na {account}, więc [28] jest za wysokie o {vat}, a sprzedaż przed podatkiem, [30] lub [32], za niska o {vat}. Dotyczą sprzedaży z innego okresu z tym samym podatkiem, więc zapytaj księgowego, zanim cokolwiek zmienisz.',
    'vatReturn.issue.saleAtTill':
      'Sprzedaży z kasy nie można anulować. Jeśli jej okres jeszcze trwa, przyjmij zwrot w kasie i nabij ją ponownie. Jeśli się skończył, zapytaj księgowego.',
    'vatReturn.issue.SALES_ON_OWN_TEMPLATE':
      'Te faktury sprzedaży używają własnego szablonu podatku firmy, więc ta deklaracja je pomija: {net} przed podatkiem i {vat} VAT. W księgach są poprawne, więc ich nie anuluj. Zapytaj księgowego, do których pozycji należą, i dodaj je przed złożeniem.',
    'vatReturn.issue.SALES_ON_OWN_TEMPLATE.notes':
      'Te korekty sprzedaży używają własnego szablonu podatku firmy, więc ta deklaracja ich nie odejmuje: {net} przed podatkiem i {vat} VAT. W księgach są poprawne, więc ich nie anuluj. Zapytaj księgowego, od których pozycji je odjąć przed złożeniem.',
    'vatReturn.issue.SALES_ON_UNKNOWN_TEMPLATE':
      'Te faktury sprzedaży używają szablonu podatku, którego ta deklaracja nie zna, więc je pomija: {net} przed podatkiem i {vat} VAT. Zapytaj księgowego, do których pozycji należą, i dodaj je przed złożeniem.',
    'vatReturn.issue.SALES_ON_UNKNOWN_TEMPLATE.notes':
      'Te korekty sprzedaży używają szablonu podatku, którego ta deklaracja nie zna, więc ich nie odejmuje: {net} przed podatkiem i {vat} VAT. Zapytaj księgowego, od których pozycji je odjąć przed złożeniem.',
    'vatReturn.issue.ledgerDiffers': 'Księga różni się od deklaracji: zobacz uzgodnienie z księgą.',
    'vatReturn.issue.ledgerDiffers.owner': 'Deklaracja nie zgadza się z twoimi księgami: zobacz „Czy zgadza się z twoimi księgami?”.',
    'vatReturn.notFilled.37': 'Brak w księgach: 0.',
    'vatReturn.notFilled.38': 'Brak w księgach: 0.',
    'vatReturn.notFilled.39a': 'Brak w księgach: 0.',
    'vatReturn.notFilled.40b': 'Brak w księgach: 0.',
    'vatReturn.line.21': 'Brak zakupów i sprzedaży w okresie',
    'vatReturn.line.22': 'VAT do odliczenia przeniesiony z poprzedniego okresu',
    'vatReturn.line.23': 'Wartość nabytych towarów i usług',
    'vatReturn.line.24': 'VAT od nabytych towarów i usług',
    'vatReturn.line.25': 'VAT od nabytych towarów i usług do odliczenia w tym okresie',
    'vatReturn.line.26': 'Sprzedaż towarów i usług niepodlegająca VAT',
    'vatReturn.line.27': 'Sprzedaż towarów i usług podlegająca VAT',
    'vatReturn.line.28': 'VAT od sprzedaży podlegającej VAT',
    'vatReturn.line.29': 'Sprzedaż towarów i usług według stawki 0%',
    'vatReturn.line.30': 'Sprzedaż towarów i usług według stawki 5%',
    'vatReturn.line.31': 'VAT według stawki 5%',
    'vatReturn.line.32': 'Sprzedaż towarów i usług według stawki 10%',
    'vatReturn.line.33': 'VAT według stawki 10%',
    'vatReturn.line.32a': 'Sprzedaż towarów i usług niedeklarowana do opodatkowania (KKKNT)',
    'vatReturn.line.34': 'Sprzedaż towarów i usług ogółem',
    'vatReturn.line.35': 'VAT od sprzedaży ogółem',
    'vatReturn.line.36': 'VAT powstały w okresie',
    'vatReturn.line.37': 'Korekta zmniejszająca (wcześniejsze okresy)',
    'vatReturn.line.38': 'Korekta zwiększająca (wcześniejsze okresy)',
    'vatReturn.line.39a': 'VAT do odliczenia przejęty w okresie',
    'vatReturn.line.40a': 'VAT do zapłaty z działalności produkcyjnej i handlowej w okresie',
    'vatReturn.line.40b': 'VAT naliczony projektów inwestycyjnych potrącony z VAT do zapłaty',
    'vatReturn.line.40': 'VAT pozostały do zapłaty za okres',
    'vatReturn.line.41': 'VAT nieodliczony w całości w tym okresie',
    'vatReturn.line.42': 'VAT, o którego zwrot się wnioskuje',
    'vatReturn.line.43': 'VAT do odliczenia przeniesiony na następny okres',
    // issue 120 SG7: Singapore's GST F5 return page (a preview).
    // issue 120 (task inf0, lic): confirming older invoices’ UEN.
    // Issue 120 (task gn1): the owner corrects a customer's GST registration number.
    'partyGst.title': 'Popraw numer rejestracji GST klienta',
    'partyGst.lead': 'Użyj tego tylko wtedy, gdy zapisany numer jest błędny. Sprawdź właściwy w rejestracji GST klienta. Tylko Ty możesz to zrobić.',
    'partyGst.now': 'Zapisany teraz: {number}',
    'partyGst.nowNone': 'Nie zapisano numeru rejestracji GST.',
    'partyGst.noneNote': 'Nie ma czego poprawiać. Dodanie numeru należy do agenta i jest zawsze dozwolone.',
    'partyGst.moved': 'Zapisany numer zmienił się, gdy ta strona była otwarta. Obecny numer jest pokazany wyżej; sprawdź go i potwierdź ponownie.',
    'partyGst.movedNone': 'Zapisany numer usunięto, gdy ta strona była otwarta, więc nie ma już czego poprawiać.',
    'partyGst.choice': 'Co zrobić',
    'partyGst.correct': 'Popraw go',
    'partyGst.remove': 'Usuń go: klient nigdy nie był zarejestrowany w GST',
    'partyGst.number': 'Właściwy numer rejestracji GST',
    'partyGst.effects': 'Co to zmieni',
    'partyGst.changes': 'Zmienia się',
    'partyGst.change.new': 'Nowe faktury, noty kredytowe i szkice używają nowego numeru.',
    'partyGst.change.newRemove': 'Nowe faktury, noty kredytowe i szkice nie mają numeru rejestracji GST.',
    'partyGst.change.drafts': 'Zatwierdzone szkice do ponownego zatwierdzenia: {count}',
    'partyGst.change.reprint': 'Zaksięgowane sprzedaże bez zapisanego numeru, wydrukowane ponownie z nowym: {count}',
    'partyGst.change.reprintRemove': 'Zaksięgowane sprzedaże bez zapisanego numeru, wydrukowane ponownie bez numeru: {count}',
    'partyGst.change.purchasesRemove': 'Zaksięgowane zakupy od tej strony, których wydruki nie pokażą numeru; kontrola InvoiceNow oznaczy te w jej zakresie jako bez numeru GST dostawcy: {count}',
    'partyGst.change.purchases': 'Zaksięgowane zakupy od tej strony, których wydruki i zestawienie zakupów GST pokażą nowy numer: {count}',
    'partyGst.f5.title': 'Sprzedaże w rozliczeniu przez klienta, które oznaczy deklaracja GST F5: {count}',
    'partyGst.f5.body': 'Rozliczenie przez klienta (SRCA-S) dotyczy tylko klienta zarejestrowanego w GST. Te, do których nie wystawiono jeszcze noty kredytowej, wymagają noty kredytowej i nowej faktury ze stawką standardową, przez agenta. Nadal możesz potwierdzić.',
    'partyGst.keeps': 'Nie zmienia się',
    'partyGst.keepsLine': 'Zaksięgowane sprzedaże wystawione z numerem {number}, które go zachowują: {count}',
    'partyGst.keepsNone': 'Żadnej zaksięgowanej sprzedaży nie wystawiono z numerem {number}.',
    'partyGst.mark.prepared': 'Przygotowano plik InvoiceNow',
    'partyGst.notListed': 'Wymieniono tylko najnowsze: {count}.',
    'partyGst.fixOne': 'Aby poprawić którąś, poproś agenta o notę kredytową do niej i nową fakturę.',
    'partyGst.summary.correct': 'Zapisuje {to} zamiast {from} dla nowych dokumentów. Zaksięgowane sprzedaże zachowują numer, z którym je wystawiono.',
    'partyGst.summary.remove': 'Usuwa {from}: nowe dokumenty nie mają numeru. Zaksięgowane sprzedaże zachowują numer, z którym je wystawiono.',
    'partyGst.confirm': 'Potwierdź',
    'partyGst.confirmCorrect': 'Popraw numer',
    'partyGst.confirmRemove': 'Usuń numer',
    'partyGst.done.headingCorrect': 'Numer poprawiony',
    'partyGst.done.headingRemove': 'Numer usunięty',
    'partyGst.done.now': 'Zapisany numer rejestracji GST to teraz {number}.',
    'partyGst.done.nowNone': '{party} nie ma teraz zapisanego numeru rejestracji GST.',
    'partyGst.done.shape': 'Zapisano, ale to nie wygląda na numer rejestracji GST. Sprawdź go w rejestracji GST klienta.',
    'partyGst.done.kept': 'Zaksięgowane sprzedaże wystawione z numerem {number}: {count}. Zachowują go.',
    'partyGst.done.next': 'Dalej: dla każdej, która potrzebuje właściwego numeru, poproś agenta o notę kredytową do niej i nową fakturę.',
    'partyGst.done.back': 'Wróć: {page}',
    'partyGst.error.choice': 'Wybierz: popraw numer albo go usuń.',
    'partyGst.error.empty': 'Wpisz właściwy numer.',
    'partyGst.error.same': 'To już jest zapisany numer.',
    'partyGst.error.number': 'Nie można zapisać tego numeru. Sprawdź go i wpisz ponownie.',
    'invoiceNowConfirm.title': 'Potwierdź UEN na starszych fakturach',
    'invoiceNowConfirm.sides.sales': 'Klient',
    'invoiceNowConfirm.sides.purchase': 'Dostawca',
    'invoiceNowConfirm.sides.both': 'Klient i dostawca',
    'invoiceNowConfirm.lead':
      'Te faktury zaksięgowano, zanim Pacioli zaczął zapisywać UEN przy każdej z nich. Sprawdź go na oryginalnej fakturze i potwierdź tutaj. Tylko Ty możesz to zrobić i nie da się tego cofnąć.',
    'invoiceNowConfirm.documents': 'Dokumenty ({count})',
    'invoiceNowConfirm.sales': 'Sprzedaż ({count})',
    'invoiceNowConfirm.purchases': 'Zakupy ({count})',
    'invoiceNowConfirm.more':
      'Po nich zostaje jeszcze {count}: potwierdź je w następnej kolejności.',
    'invoiceNowConfirm.choice': 'Kogo dotyczą te faktury?',
    'invoiceNowConfirm.business': 'Firma',
    'invoiceNowConfirm.number': 'UEN lub numer rejestracyjny, jak na fakturze',
    'invoiceNowConfirm.numberHint':
      'Dla firmy zagranicznej wpisz jej numer rejestracyjny.',
    'invoiceNowConfirm.gstNumber':
      'Nr rejestracji GST klienta, jak na fakturze',
    'invoiceNowConfirm.gstNumberHint':
      'Tylko jeśli faktury sprzedaży go zawierały; jeśli nie, zostaw puste. Zapisuje się go tylko przy sprzedaży.',
    'invoiceNowConfirm.individual': 'Osoba fizyczna',
    'invoiceNowConfirm.individualSales':
      'Klient będący osobą prywatną: w InvoiceNow wpisuje się NA.',
    'invoiceNowConfirm.individualPurchases':
      'Jednoosobowa działalność bez UEN: InvoiceNow używa jej numeru rejestracji GST, sprawdzanego osobno.',
    'invoiceNowConfirm.partyNow': 'Obecnie przy kontrahencie: {value}',
    'invoiceNowConfirm.partyNowIndividual': 'osoba fizyczna',
    'invoiceNowConfirm.partyNowUen':
      'Obecnie przy kontrahencie: UEN lub numer rejestracyjny {value}',
    'invoiceNowConfirm.partyNowGst':
      'Obecnie przy kontrahencie: nr rejestracji GST {value}',
    'invoiceNowConfirm.summary.business':
      'Potwierdza UEN lub numer rejestracyjny {number} dla dokumentów: {count}. Potem nie można tego zmienić.',
    'invoiceNowConfirm.summary.businessOne':
      'Potwierdza UEN lub numer rejestracyjny {number} dla 1 dokumentu. Potem nie można tego zmienić.',
    'invoiceNowConfirm.summary.businessGst':
      'Potwierdza UEN lub numer rejestracyjny {number} i nr rejestracji GST klienta {gst} dla dokumentów: {count}. Potem nie można tego zmienić.',
    'invoiceNowConfirm.summary.businessGstOne':
      'Potwierdza UEN lub numer rejestracyjny {number} i nr rejestracji GST klienta {gst} dla 1 dokumentu. Potem nie można tego zmienić.',
    'invoiceNowConfirm.summary.businessGstSome':
      'Potwierdza UEN lub numer rejestracyjny {number} dla dokumentów: {count}, a nr rejestracji GST klienta {gst} dla faktur sprzedaży wśród nich ({sales}). Potem nie można tego zmienić.',
    'invoiceNowConfirm.summary.gstNoSales':
      'Tym razem numer rejestracji GST nie zostanie zapisany: żaden z zaznaczonych dokumentów nie jest sprzedażą.',
    'invoiceNowConfirm.summary.individual':
      'Potwierdza, że dokumenty ({count}) dotyczą osoby fizycznej (bez numeru). Potem nie można tego zmienić.',
    'invoiceNowConfirm.summary.individualOne':
      'Potwierdza, że 1 dokument dotyczy osoby fizycznej (bez numeru). Potem nie można tego zmienić.',
    'invoiceNowConfirm.confirm': 'Potwierdź',
    'invoiceNowConfirm.error.choice': 'Wybierz firmę albo osobę fizyczną.',
    'invoiceNowConfirm.error.number':
      'Wpisz UEN lub numer rejestracyjny z oryginalnej faktury.',
    'invoiceNowConfirm.error.gst':
      'Tego nr rejestracji GST nie można zapisać przy tych dokumentach. Sprawdź go na oryginalnych fakturach sprzedaży albo zostaw puste.',
    'invoiceNowConfirm.error.documents': 'Zaznacz co najmniej jeden dokument.',
    'invoiceNowConfirm.dropped':
      '{numbers} nie wymagają już potwierdzenia (zostały potwierdzone albo ich plik został przygotowany), więc usunięto je z listy. Nic nie zostało zapisane. Potwierdź ponownie pozostałe.',
    'invoiceNowConfirm.error.notSaved':
      'Nic nie zostało zapisane: jednego z tych dokumentów nie można teraz tu potwierdzić. Sprawdź listę i potwierdź ponownie.',
    'invoiceNowConfirm.done.heading': 'Potwierdzono',
    'invoiceNowConfirm.done.business':
      'UEN lub numer rejestracyjny {number} zapisano na dokumentach: {count}.',
    'invoiceNowConfirm.done.businessOne':
      'UEN lub numer rejestracyjny {number} zapisano na 1 dokumencie.',
    'invoiceNowConfirm.done.businessGst':
      'UEN lub numer rejestracyjny {number} i nr rejestracji GST klienta {gst} zapisano na dokumentach: {count}.',
    'invoiceNowConfirm.done.businessGstOne':
      'UEN lub numer rejestracyjny {number} i nr rejestracji GST klienta {gst} zapisano na 1 dokumencie.',
    'invoiceNowConfirm.done.businessGstSome':
      'UEN lub numer rejestracyjny {number} zapisano na dokumentach: {count}, a nr rejestracji GST klienta {gst} na fakturach sprzedaży wśród nich ({sales}).',
    'invoiceNowConfirm.done.individual':
      'Dokumenty ({count}) zapisano jako dotyczące osoby fizycznej.',
    'invoiceNowConfirm.done.individualOne':
      '1 dokument zapisano jako dotyczący osoby fizycznej.',
    'invoiceNowConfirm.done.remaining':
      'Pozostałe dokumenty tego kontrahenta do potwierdzenia: {count}.',
    'invoiceNowConfirm.backToF5': 'Wróć do deklaracji GST F5',
    'invoiceNowConfirm.empty': 'Nic więcej do potwierdzenia dla: {party}.',
    'gstF5.title': 'Deklaracja GST F5 (podgląd)',
    'gstF5.tabTitle': 'Deklaracja GST F5 {from} – {to}',
    'gstF5.preview': 'Podgląd: singapurski księgowy musi to sprawdzić przed użyciem. Pacioli nigdy nie składa ani nie wysyła deklaracji podatkowej.',
    'gstF5.year': 'Rok obrotowy',
    'gstF5.period': 'Okres',
    'gstF5.quarters': 'Kwartały',
    'gstF5.months': 'Miesiące',
    'gstF5.otherDates': 'Inne daty',
    'gstF5.print': 'Drukuj (lub zapisz jako PDF)',
    'gstF5.refused.before2024': 'Ten okres zaczyna się przed 1 stycznia 2024. Pacioli zna zasady IRAS dopiero od 2024 roku, więc nie podaje deklaracji F5 za ten okres. Wybierz okres od stycznia 2024 albo zapytaj księgowego o wcześniejsze okresy.',
    'gstF5.refused.notSingapore': 'Deklaracja GST F5 jest dla firmy z Singapuru, a ta firma nie jest tak skonfigurowana.',
    'gstF5.state.notRegistered': 'Ta firma nie ma numeru rejestracji GST w Ustawieniach, więc nie składa deklaracji GST F5.',
    'gstF5.state.addNumber': 'Dodaj numer rejestracji GST',
    'gstF5.state.ownerAdds': 'Właściciel dodaje go w Ustawieniach.',
    'gstF5.state.notEnded': 'Ten okres kończy się {date}, więc liczby mogą się jeszcze zmienić.',
    'gstF5.state.uncoded.one': '{count} wiersz nie ma kodu GST, więc pola mogą być niepełne.',
    'gstF5.state.uncoded.few': '{count} wiersze nie mają kodu GST, więc pola mogą być niepełne.',
    'gstF5.state.uncoded.many': '{count} wierszy nie ma kodu GST, więc pola mogą być niepełne.',
    'gstF5.state.uncoded.other': '{count} wiersza nie ma kodu GST, więc pola mogą być niepełne.',
    'gstF5.state.seeLines': 'Zobacz te wiersze',
    'gstF5.state.issues.one':
      '{count} sprawa do sprawdzenia przed złożeniem deklaracji',
    'gstF5.state.issues.few':
      '{count} sprawy do sprawdzenia przed złożeniem deklaracji',
    'gstF5.state.issues.many':
      '{count} spraw do sprawdzenia przed złożeniem deklaracji',
    'gstF5.state.issues.other':
      '{count} sprawy do sprawdzenia przed złożeniem deklaracji',
    'gstF5.state.seeIssues.one': 'Zobacz',
    'gstF5.state.seeIssues.few': 'Zobacz',
    'gstF5.state.seeIssues.many': 'Zobacz',
    'gstF5.state.seeIssues.other': 'Zobacz',
    'gstF5.invoiceNow.title': 'InvoiceNow',
    'gstF5.invoiceNow.body':
      'Firma, która dobrowolnie zarejestrowała się jako podatnik GST od 1 kwietnia 2026 r. (nowo założona spółka: od 1 listopada 2025 r.), musi przesyłać dane faktur do IRAS przez InvoiceNow. Pacioli nie wysyła danych faktur, więc taka firma potrzebuje rozwiązania InvoiceNow-Ready obok Pacioli. Pozostali podatnicy GST dołączą od 1 kwietnia 2028 r. lub później, zależnie od wielkości.',
    'gstF5.box17.yesValue': 'Tak · {value}',
    'gstF5.box17.yes': 'Tak',
    'gstF5.box17.no': 'Nie',
    'gstF5.issue.caNotRegistered':
      'Kod SRCA-S (rozliczenie przez nabywcę), ale klient {party} nie ma numeru rejestracyjnego GST.',
    'gstF5.issue.caNotRegisteredWhy':
      'IRAS stosuje rozliczenie przez nabywcę tylko wobec klienta zarejestrowanego jako podatnik GST; sprzedaż komukolwiek innemu podlega stawce podstawowej (SR). Sprawdź numer klienta albo zapytaj księgowego o kod.',
    'gstF5.issue.caThreshold':
      'Wiersze objęte rozliczeniem przez nabywcę wynoszą {value} przed GST: nie więcej niż 10 000 SGD.',
    'gstF5.issue.caThresholdWhyOption':
      'IRAS stosuje rozliczenie przez nabywcę powyżej 10 000 SGD, chyba że sprzedawca obejmuje nim tego klienta bez względu na wartość w ramach opcji IRAS, na podstawie pisemnej umowy, którą strony wspólnie zgłosiły Comptrollerowi GST w IRAS, i przy spełnieniu corocznych warunków. Sprawdź kod z księgowym.',
    'gstF5.notFromBooksNote':
      'Pacioli wypełnia z ksiąg pola od 1 do 9, pole 13 i pole 17. Pól od 10 do 12, od 14 do 16 i od 18 do 21 nie ma w księgach, więc są wyszarzone: odpowiedz na nie sam albo zapytaj księgowego.',
    'gstF5.notFromBooksNote14':
      'Pacioli wypełnia z ksiąg pola od 1 do 9, pole 13, pole 14 i pole 17. Pól od 10 do 12, pól 15 i 16 oraz od 18 do 21 nie ma w księgach, więc są wyszarzone: odpowiedz na nie sam albo zapytaj księgowego.',
    'gstF5.col.box': 'Pole',
    'gstF5.col.toEnter': 'Do wpisania',
    'gstF5.notFromBooks': 'Nie z ksiąg',
    'gstF5.fromBooks': 'w księgach: {amount}',
    'gstF5.box8.payable': 'do zapłaty na rzecz IRAS',
    'gstF5.box8.claimable': 'do zwrotu od IRAS',
    'gstF5.box8.nil': 'zero: nic do zapłaty ani do zwrotu',
    'gstF5.box.1': 'Łączna wartość dostaw opodatkowanych stawką podstawową',
    'gstF5.box.2': 'Łączna wartość dostaw opodatkowanych stawką zerową',
    'gstF5.box.3': 'Łączna wartość dostaw zwolnionych',
    'gstF5.box.4': 'Łączna wartość pól (1) + (2) + (3)',
    'gstF5.box.5': 'Łączna wartość zakupów opodatkowanych',
    'gstF5.box.6': 'GST należny',
    'gstF5.box.7': 'GST naliczony i wnioskowane zwroty',
    'gstF5.box.8': 'GST netto do zapłaty na rzecz IRAS lub do zwrotu od IRAS',
    'gstF5.box.9': 'Łączna wartość towarów importowanych w ramach programów MES, A3PL lub innych zatwierdzonych programów',
    'gstF5.box.10': 'Czy firma odliczyła GST zwrócony turystom?',
    'gstF5.box.11': 'Czy firma złożyła wnioski o ulgę na złe długi i/lub o zwrot przy transakcjach z odwrotnym obciążeniem?',
    'gstF5.box.12': 'Czy firma odliczyła GST sprzed rejestracji?',
    'gstF5.box.13': 'Przychód',
    'gstF5.box.14': 'Czy firma importowała usługi i/lub towary o niskiej wartości objęte GST w ramach odwrotnego obciążenia?',
    'gstF5.box.15': 'Czy firma prowadziła platformę handlu elektronicznego dostarczającą usługi zdalne objęte GST w imieniu dostawców zewnętrznych?',
    'gstF5.box.16': 'Czy firma jest pośrednikiem w ponownej wysyłce (redeliverer) lub operatorem platformy handlu elektronicznego dostarczającym importowane towary o niskiej wartości w imieniu dostawców zewnętrznych?',
    'gstF5.box.17': 'Czy firma dostarczała importowane towary o niskiej wartości objęte GST?',
    'gstF5.box.18': 'GST netto według pola 8 powyżej',
    'gstF5.box.19': 'Odroczony GST od importu do zapłaty',
    'gstF5.box.20': 'Łączny podatek do zapłaty na rzecz IRAS lub do zwrotu od IRAS',
    'gstF5.box.21': 'Łączna wartość towarów importowanych w ramach tego programu',
    'gstF5.box13Caveat': 'Wszystkie konta przychodów, tak jak w księgach. IRAS pyta o przychód podstawowy, bez przychodów pozaoperacyjnych, takich jak zyski ze zbycia aktywów i dotacje: księgowy je odejmuje.',
    'gstF5.tieTitle': 'Jak pola 6 i 7 zgadzają się z księgami',
    'gstF5.tieIntro':
      'Pola 6 i 7 to obroty kont GST w okresie. Każde porównano z GST na wierszach faktur naliczających GST: SR lub SRLVG przy sprzedaży, TX przy zakupie.',
    'gstF5.tieIntroTwoSided':
      'Zakupy na {codes} są w obu: GST do zapłaty w polu 6, ten sam GST do odliczenia w polu 7.',
    'gstF5.ties': 'Zgodne z księgami',
    'gstF5.differs': 'Różni się od ksiąg',
    'gstF5.tie.account': 'Konto',
    'gstF5.tie.boxCode': 'Pole {box} · {code}',
    'gstF5.tie.books': 'W księgach',
    'gstF5.tie.fromLines': 'Na wierszach faktur',
    'gstF5.tie.difference': 'Różnica',
    'gstF5.differencesTitle': 'Zapisy tworzące różnicę',
    'gstF5.difference': '{date}, {account} {amount}',
    'gstF5.settlementsTitle': 'Pominięte w polach 6 i 7: zapisy, które tylko płacą, zwracają lub potrącają GST',
    'gstF5.settlement.payment': '{date}, GST zapłacony do IRAS, {amount}',
    'gstF5.settlement.refund': '{date}, GST zwrócony przez IRAS, {amount}',
    'gstF5.settlement.offset': '{date}, potrącenie GST-Input z GST-Output, {amount}',
    'gstF5.uncodedTitle': 'Wiersze bez kodu GST ({count})',
    'gstF5.uncoded.line': 'wiersz {line}',
    'gstF5.uncoded.draft': 'Szkic',
    'gstF5.uncoded.posted': 'Zaksięgowana',
    'gstF5.uncoded.otherTemplate': 'Jego szablon podatkowy, {tax}, nie jest kodem IRAS.',
    'gstF5.uncoded.namedAsCode':
      'Jego szablon podatkowy, {tax}, ma nazwę kodu IRAS, ale nie jest ustawiony jak ten kod.',
    'gstF5.uncoded.draftWay': 'Szkic nie wchodzi do deklaracji, dopóki nie zostanie zaksięgowany: nadaj wierszowi kod GST przed zaksięgowaniem.',
    'gstF5.uncoded.draftFact': 'Szkic nie wchodzi do deklaracji, dopóki nie zostanie zaksięgowany z kodem GST.',
    'gstF5.uncoded.leftOutSale': 'Jest pominięty w polach od 1 do 4 (pole 13 nadal liczy go jako przychód).',
    'gstF5.uncoded.leftOutPurchase': 'Jest pominięty w polu 5.',
    'gstF5.uncoded.postedWay': 'Zaksięgowanej faktury nie można edytować: agent może ją skorygować fakturą korygującą i nową fakturą, do zatwierdzenia przez właściciela.',
    'gstF5.issuesTitle': 'Do sprawdzenia',
    'gstF5.issue.discount': 'Rabat na całą fakturę: {amount}.',
    'gstF5.issue.discountAfterTax': 'Rabat {amount}, udzielony po podatku.',
    'gstF5.issue.discountWhy': 'IRAS liczy dostawę po cenie po rabacie, ale ten GST policzono przed rabatem, więc pola zawierają kwotę bez rabatu. Poproś księgowego o ich korektę.',
    'gstF5.issue.boxes': 'Dotyczy pól: {boxes}.',
    'gstF5.issue.noBox': 'Żaden z jej wierszy nie jest w polach wypełnianych przez Pacioli, więc żadne pole się nie zmienia.',
    'gstF5.issue.points.one': '{count} punkt lojalnościowy',
    'gstF5.issue.points.few': '{count} punkty lojalnościowe',
    'gstF5.issue.points.many': '{count} punktów lojalnościowych',
    'gstF5.issue.points.other': '{count} punktu lojalnościowego',
    'gstF5.issue.loyalty': 'Wykorzystuje {points} o wartości {value}.',
    'gstF5.issue.loyaltyNoValue': 'Wykorzystuje {points}.',
    'gstF5.issue.loyaltyWhy': 'GST naliczono od pełnych wierszy. Jeśli własne punkty firmy liczą się jako rabat, IRAS oczekiwałby GST od ceny po odjęciu punktów; Pacioli tego nie potwierdził. Poproś księgowego o potwierdzenie, a jeśli tak, o korektę pól.',
    'gstF5.issue.ledgerDiffers': 'Konta GST nie zgadzają się z GST z faktur. Pola 6 i 7 to obroty tych kont, więc zawierają zapisy wymienione przy uzgodnieniu. Jeśli któryś z nich nie jest GST z tego okresu, księgowy wyłącza go z pola 6 lub 7.',
    'gstF5.issue.box13Negative': 'Pole 13 (przychód) wynosi {value} za ten okres: konta przychodów bardziej zmalały, niż wzrosły, na przykład gdy faktury korygujące przewyższają sprzedaż. IRAS nie przyjmuje ujemnego przychodu: zapytaj księgowego, co wpisać.',
    'gstF5.issue.accountMissing': 'Plan kont nie ma konta {account}, z którego Pacioli czyta pole {box}, więc pole {box} wynosi 0. Jeśli firma księguje ten GST na innym koncie, zapytaj księgowego o pole {box}.',
    'gstF5.csv.label': 'Treść',
    'gstF5.csv.inBooks': 'Kwota w księgach',
    // Issue 120, InvoiceNow slice 1 (its screen): the readiness on the F5 page.
    'gstF5.invoiceNow.status.companyAndDocuments':
      'Niegotowe: w danych Twojej firmy oraz w {n} z {documents} brakuje informacji wymaganych przez InvoiceNow.',
    'gstF5.invoiceNow.status.company':
      'Niegotowe: w danych Twojej firmy brakuje informacji wymaganych przez InvoiceNow.',
    'gstF5.invoiceNow.status.documents.one':
      'Niegotowe: w {count} z {documents} brakuje informacji wymaganych przez InvoiceNow.',
    'gstF5.invoiceNow.status.documents.few':
      'Niegotowe: w {count} z {documents} brakuje informacji wymaganych przez InvoiceNow.',
    'gstF5.invoiceNow.status.documents.many':
      'Niegotowe: w {count} z {documents} brakuje informacji wymaganych przez InvoiceNow.',
    'gstF5.invoiceNow.status.documents.other':
      'Niegotowe: w {count} z {documents} brakuje informacji wymaganych przez InvoiceNow.',
    'gstF5.invoiceNow.status.documentsTotal.one':
      '{count} faktury sprzedaży lub zakupu',
    'gstF5.invoiceNow.status.documentsTotal.few':
      '{count} faktur sprzedaży i zakupu',
    'gstF5.invoiceNow.status.documentsTotal.many':
      '{count} faktur sprzedaży i zakupu',
    'gstF5.invoiceNow.status.documentsTotal.other':
      '{count} faktury sprzedaży i zakupu',
    'gstF5.invoiceNow.status.uncoded.one':
      '{count} faktura sprzedaży lub zakupu ma wiersze bez kodu GST, więc nie wiadomo jeszcze, czy wchodzi w zakres InvoiceNow.',
    'gstF5.invoiceNow.status.uncoded.few':
      '{count} faktury sprzedaży lub zakupu mają wiersze bez kodu GST, więc nie wiadomo jeszcze, czy wchodzą w zakres InvoiceNow.',
    'gstF5.invoiceNow.status.uncoded.many':
      '{count} faktur sprzedaży lub zakupu ma wiersze bez kodu GST, więc nie wiadomo jeszcze, czy wchodzą w zakres InvoiceNow.',
    'gstF5.invoiceNow.status.uncoded.other':
      '{count} faktury sprzedaży lub zakupu ma wiersze bez kodu GST, więc nie wiadomo jeszcze, czy wchodzi w zakres InvoiceNow.',
    'gstF5.invoiceNow.status.ready.one':
      '{count} faktura sprzedaży lub zakupu w zakresie InvoiceNow ma dane, które sprawdza Pacioli. Agent może tworzyć pliki sprzedaży; Pacioli ich nie wysyła.',
    'gstF5.invoiceNow.status.ready.few':
      '{count} faktury sprzedaży i zakupu w zakresie InvoiceNow mają dane, które sprawdza Pacioli. Agent może tworzyć pliki sprzedaży; Pacioli ich nie wysyła.',
    'gstF5.invoiceNow.status.ready.many':
      '{count} faktur sprzedaży i zakupu w zakresie InvoiceNow ma dane, które sprawdza Pacioli. Agent może tworzyć pliki sprzedaży; Pacioli ich nie wysyła.',
    'gstF5.invoiceNow.status.ready.other':
      '{count} faktury sprzedaży i zakupu w zakresie InvoiceNow ma dane, które sprawdza Pacioli. Agent może tworzyć pliki sprzedaży; Pacioli ich nie wysyła.',
    'gstF5.invoiceNow.status.readyExcept.one':
      '{count} faktura sprzedaży lub zakupu w zakresie InvoiceNow ma dane, które sprawdza Pacioli, oprócz {reversed}. Pacioli nie wysyła żadnych plików.',
    'gstF5.invoiceNow.status.readyExcept.few':
      '{count} faktury sprzedaży i zakupu w zakresie InvoiceNow mają dane, które sprawdza Pacioli, oprócz {reversed}. Pacioli nie wysyła żadnych plików.',
    'gstF5.invoiceNow.status.readyExcept.many':
      '{count} faktur sprzedaży i zakupu w zakresie InvoiceNow ma dane, które sprawdza Pacioli, oprócz {reversed}. Pacioli nie wysyła żadnych plików.',
    'gstF5.invoiceNow.status.readyExcept.other':
      '{count} faktury sprzedaży i zakupu w zakresie InvoiceNow ma dane, które sprawdza Pacioli, oprócz {reversed}. Pacioli nie wysyła żadnych plików.',
    'gstF5.invoiceNow.status.readyExcept.reversed.one':
      '{count} dokumentu skorygowanego w całości',
    'gstF5.invoiceNow.status.readyExcept.reversed.few':
      '{count} dokumentów skorygowanych w całości',
    'gstF5.invoiceNow.status.readyExcept.reversed.many':
      '{count} dokumentów skorygowanych w całości',
    'gstF5.invoiceNow.status.readyExcept.reversed.other':
      '{count} dokumentu skorygowanego w całości',
    'gstF5.invoiceNow.status.readyExcept.allReversed.one':
      '{count} faktura sprzedaży lub zakupu w zakresie InvoiceNow jest skorygowana w całości, więc nie dostaje pliku InvoiceNow.',
    'gstF5.invoiceNow.status.readyExcept.allReversed.few':
      '{count} faktury sprzedaży i zakupu w zakresie InvoiceNow są skorygowane w całości, więc żadna nie dostaje pliku InvoiceNow.',
    'gstF5.invoiceNow.status.readyExcept.allReversed.many':
      '{count} faktur sprzedaży i zakupu w zakresie InvoiceNow jest skorygowanych w całości, więc żadna nie dostaje pliku InvoiceNow.',
    'gstF5.invoiceNow.status.readyExcept.allReversed.other':
      '{count} faktury sprzedaży i zakupu w zakresie InvoiceNow jest skorygowanych w całości, więc żadna nie dostaje pliku InvoiceNow.',
    'gstF5.invoiceNow.status.none':
      'Żadna zaksięgowana faktura sprzedaży ani zakupu z tego okresu nie wchodzi w zakres InvoiceNow.',
    'gstF5.invoiceNow.status.alsoUncoded.one':
      'Jeszcze {count} ma wiersze bez kodu GST.',
    'gstF5.invoiceNow.status.alsoUncoded.few':
      'Jeszcze {count} mają wiersze bez kodu GST.',
    'gstF5.invoiceNow.status.alsoUncoded.many':
      'Jeszcze {count} ma wiersze bez kodu GST.',
    'gstF5.invoiceNow.status.alsoUncoded.other':
      'Jeszcze {count} ma wiersze bez kodu GST.',
    'gstF5.invoiceNow.status.seeMissing': 'Zobacz, czego brakuje',
    'gstF5.invoiceNow.status.seeDocuments.one': 'Zobacz',
    'gstF5.invoiceNow.status.seeDocuments.few': 'Zobacz',
    'gstF5.invoiceNow.status.seeDocuments.many': 'Zobacz',
    'gstF5.invoiceNow.status.seeDocuments.other': 'Zobacz',
    'gstF5.invoiceNow.status.readFrom':
      'Dane odczytano od {date}: dokumenty z wcześniejszą datą są poza zakresem InvoiceNow.',
    'gstF5.invoiceNowData.title': 'Dane do InvoiceNow',
    'gstF5.invoiceNowData.lead':
      'Ta sekcja tylko sprawdza dane. Agent może tworzyć pliki InvoiceNow dla części sprzedaży; Pacioli niczego nie wysyła.',
    'gstF5.invoiceNowData.readFrom':
      'Dane odczytano od {date}: dokumenty z wcześniejszą datą są poza zakresem InvoiceNow.',
    'gstF5.invoiceNowData.company.title': 'Twoja firma',
    'gstF5.invoiceNowData.company.addInSettings': 'Dodaj go w Ustawieniach',
    'gstF5.invoiceNowData.company.askAgent': 'Poproś agenta o uzupełnienie.',
    'gstF5.invoiceNowData.company.ownerAdds': 'Uzupełnia to właściciel.',
    'gstF5.invoiceNowData.company.ownerAsksAgent':
      'Właściciel prosi agenta o uzupełnienie.',
    'gstF5.invoiceNowData.company.peppolWay':
      'To identyfikator, który Twój punkt dostępowy InvoiceNow (Access Point) rejestruje dla Twojej firmy: zwykle 0195:SGUEN i Twój numer UEN. Poproś agenta o uzupełnienie.',
    'gstF5.invoiceNowData.company.peppolWayViewer':
      'To identyfikator, który Twój punkt dostępowy InvoiceNow (Access Point) rejestruje dla Twojej firmy: zwykle 0195:SGUEN i Twój numer UEN. Właściciel prosi agenta o uzupełnienie.',
    'gstF5.invoiceNowData.company.peppolFormWay':
      'To identyfikator, który Twój punkt dostępowy InvoiceNow (Access Point) rejestruje dla Twojej firmy, w formacie IMDA: zwykle 0195:SGUEN i Twój numer UEN. Poproś agenta o ponowne ustawienie.',
    'gstF5.invoiceNowData.company.peppolFormWayViewer':
      'To identyfikator, który Twój punkt dostępowy InvoiceNow (Access Point) rejestruje dla Twojej firmy, w formacie IMDA: zwykle 0195:SGUEN i Twój numer UEN. Właściciel prosi agenta o ponowne ustawienie.',
    'gstF5.invoiceNowData.company.waiting.one':
      '{count} faktura sprzedaży lub zakupu czeka tylko na te dane.',
    'gstF5.invoiceNowData.company.waiting.few':
      '{count} faktury sprzedaży i zakupu czekają tylko na te dane.',
    'gstF5.invoiceNowData.company.waiting.many':
      '{count} faktur sprzedaży i zakupu czeka tylko na te dane.',
    'gstF5.invoiceNowData.company.waiting.other':
      '{count} faktury sprzedaży i zakupu czeka tylko na te dane.',
    'gstF5.invoiceNowData.correction.title': 'Do korekty ({count})',
    'gstF5.invoiceNowData.correction.way':
      'Zaksięgowano je bez tych danych, więc nie można ich edytować. Poproś agenta o korektę każdej: fakturą korygującą i nową fakturą (przy zakupie: fakturą korygującą zakupu i nową fakturą zakupu), które zatwierdzasz.',
    'gstF5.invoiceNowData.correction.wayViewer':
      'Zaksięgowano je bez tych danych, więc nie można ich edytować. Agent może skorygować każdą fakturą korygującą i nową fakturą (przy zakupie: fakturą korygującą zakupu i nową fakturą zakupu), które zatwierdza właściciel.',
    'gstF5.invoiceNowData.correction.wayRate':
      'Zaksięgowano je z GST według innych stawek niż stawki ich kodów, więc nie można ich edytować. Poproś agenta o korektę każdej: fakturą korygującą i nową fakturą (przy zakupie: fakturą korygującą zakupu i nową fakturą zakupu), które zatwierdzasz.',
    'gstF5.invoiceNowData.correction.wayRateViewer':
      'Zaksięgowano je z GST według innych stawek niż stawki ich kodów, więc nie można ich edytować. Agent może skorygować każdą fakturą korygującą i nową fakturą (przy zakupie: fakturą korygującą zakupu i nową fakturą zakupu), które zatwierdza właściciel.',
    'gstF5.invoiceNowData.correction.wayRateMixed':
      'Zaksięgowano je bez tych danych lub z GST według innych stawek niż stawki ich kodów, więc nie można ich edytować. Poproś agenta o korektę każdej: fakturą korygującą i nową fakturą (przy zakupie: fakturą korygującą zakupu i nową fakturą zakupu), które zatwierdzasz.',
    'gstF5.invoiceNowData.correction.wayRateMixedViewer':
      'Zaksięgowano je bez tych danych lub z GST według innych stawek niż stawki ich kodów, więc nie można ich edytować. Agent może skorygować każdą fakturą korygującą i nową fakturą (przy zakupie: fakturą korygującą zakupu i nową fakturą zakupu), które zatwierdza właściciel.',
    'gstF5.invoiceNowData.correction.wayPosted':
      'Są już zaksięgowane, więc nie można ich edytować. Poproś agenta o korektę każdej: fakturą korygującą i nową fakturą (przy zakupie: fakturą korygującą zakupu i nową fakturą zakupu), które zatwierdzasz.',
    'gstF5.invoiceNowData.correction.wayPostedViewer':
      'Są już zaksięgowane, więc nie można ich edytować. Agent może skorygować każdą fakturą korygującą i nową fakturą (przy zakupie: fakturą korygującą zakupu i nową fakturą zakupu), które zatwierdza właściciel.',
    'gstF5.invoiceNowData.correction.note':
      'Zapytaj księgowego, jak skorygować ten dokument korygujący.',
    'gstF5.invoiceNowData.reversed.notYetCredited':
      'Jeszcze nieskorygowane: {left} z {total} (dotąd {notes}).',
    'gstF5.invoiceNowData.reversed.money': '{amount} {currency}',
    'gstF5.invoiceNowData.reversed.count.one':
      '{count} dokument skorygowany w całości nie dostaje pliku InvoiceNow:',
    'gstF5.invoiceNowData.reversed.count.few':
      '{count} dokumenty skorygowane w całości nie dostają pliku InvoiceNow:',
    'gstF5.invoiceNowData.reversed.count.many':
      '{count} dokumentów skorygowanych w całości nie dostaje pliku InvoiceNow:',
    'gstF5.invoiceNowData.reversed.count.other':
      '{count} dokumentu skorygowanego w całości nie dostaje pliku InvoiceNow:',
    'gstF5.invoiceNowData.reversed.countUnlisted.one':
      '{count} dokument skorygowany w całości nie dostaje pliku InvoiceNow.',
    'gstF5.invoiceNowData.reversed.countUnlisted.few':
      '{count} dokumenty skorygowane w całości nie dostają pliku InvoiceNow.',
    'gstF5.invoiceNowData.reversed.countUnlisted.many':
      '{count} dokumentów skorygowanych w całości nie dostaje pliku InvoiceNow.',
    'gstF5.invoiceNowData.reversed.countUnlisted.other':
      '{count} dokumentu skorygowanego w całości nie dostaje pliku InvoiceNow.',
    'gstF5.invoiceNowData.reversed.creditNotes.one':
      'faktura korygująca sprzedaży',
    'gstF5.invoiceNowData.reversed.creditNotes.few':
      'faktury korygujące sprzedaży',
    'gstF5.invoiceNowData.reversed.creditNotes.many':
      'faktury korygujące sprzedaży',
    'gstF5.invoiceNowData.reversed.creditNotes.other':
      'faktury korygujące sprzedaży',
    'gstF5.invoiceNowData.reversed.debitNotes.one': 'faktura korygująca zakupu',
    'gstF5.invoiceNowData.reversed.debitNotes.few': 'faktury korygujące zakupu',
    'gstF5.invoiceNowData.reversed.debitNotes.many':
      'faktury korygujące zakupu',
    'gstF5.invoiceNowData.reversed.debitNotes.other':
      'faktury korygujące zakupu',
    'gstF5.invoiceNowData.reversed.leavingCredit':
      'Faktura korygująca sprzedaży {name} do tej faktury też nie dostaje pliku InvoiceNow: {lacks}',
    'gstF5.invoiceNowData.reversed.leavingDebit':
      'Faktura korygująca zakupu {name} do tej faktury też nie dostaje pliku InvoiceNow: {lacks}',
    'gstF5.invoiceNowData.customer.title': 'Sprawdź klienta ({count})',
    'gstF5.invoiceNowData.customer.notes':
      'Zapytaj księgowego, jak skorygować te dokumenty korygujące.',
    'gstF5.invoiceNowData.customer.showAll':
      'Pokaż wszystkich klientów ({count})',
    'gstF5.invoiceNowData.customer.showFirst':
      'Pokaż tylko pierwszych {count} klientów',
    'gstF5.invoiceNowData.customer.way':
      'Jeśli klient jest firmą, skoryguj każdą z nich jak wyżej. Sprzedaż osobie prywatnej na razie nie wymaga korekty: InvoiceNow wymaga od osoby prywatnej mniej danych.',
    'gstF5.invoiceNowData.customer.wayViewer':
      'Jeśli klient jest firmą, każdą z nich koryguje się jak wyżej. Sprzedaż osobie prywatnej na razie nie wymaga korekty: InvoiceNow wymaga od osoby prywatnej mniej danych.',
    'gstF5.invoiceNowData.customer.wayAlone':
      'Jeśli klient jest firmą, poproś agenta o korektę każdej: fakturą korygującą i nową fakturą, które zatwierdzasz. Sprzedaż osobie prywatnej na razie nie wymaga korekty: InvoiceNow wymaga od osoby prywatnej mniej danych.',
    'gstF5.invoiceNowData.customer.wayAloneViewer':
      'Jeśli klient jest firmą, agent może skorygować każdą fakturą korygującą i nową fakturą, które zatwierdza właściciel. Sprzedaż osobie prywatnej na razie nie wymaga korekty: InvoiceNow wymaga od osoby prywatnej mniej danych.',
    'gstF5.invoiceNowData.details.title': 'Do uzupełnienia ({count})',
    'gstF5.invoiceNowData.details.way':
      'Poproś agenta o uzupełnienie brakujących danych. Te dokumenty od razu je uwzględnią.',
    'gstF5.invoiceNowData.details.waySupplierGst':
      'Poproś agenta o dodanie numeru rejestracji GST każdego dostawcy. Te dokumenty od razu go uwzględnią.',
    'gstF5.invoiceNowData.details.wayViewer':
      'Właściciel prosi agenta o ich uzupełnienie.',
    'gstF5.invoiceNowData.details.waySupplierGstViewer':
      'Właściciel prosi agenta o dodanie numeru rejestracji GST każdego dostawcy.',
    'gstF5.invoiceNowData.details.wayNotSigned':
      'Twój agent nie może dodać tych danych do zaksięgowanych dokumentów.',
    'gstF5.invoiceNowData.details.wayNotSignedViewer':
      'Agent nie może dodać tych danych do zaksięgowanych dokumentów.',
    // Issue 120 L20: the owner's confirm page has landed, so the owner's
    // lines (details.confirmOwner, confirm.wayOwner) link to it.
    'gstF5.invoiceNowData.details.confirmOwner':
      'Potwierdzasz go na podstawie oryginalnej faktury; agent nie może tego zrobić.',
    'gstF5.invoiceNowData.details.confirmViewer':
      'Właściciel potwierdza go na podstawie oryginalnej faktury.',
    'gstF5.invoiceNowData.details.notSignedConfirm':
      'Zmiana danych klienta teraz nie obejmie tego dokumentu: potwierdzasz ten numer na tej samej stronie co UEN.',
    'gstF5.invoiceNowData.details.notSignedConfirmViewer':
      'Zmiana danych klienta teraz nie obejmie tego dokumentu: właściciel potwierdza ten numer na tej samej stronie co UEN.',
    // Issue 120 in1c (Product/UX's as-built S3-1): the older documents
    // whose only lack is the owner's confirmation of the UEN, by party.
    'gstF5.invoiceNowData.confirm.title':
      'Potwierdź starsze numery UEN ({count})',
    'gstF5.invoiceNowData.confirm.showAll':
      'Pokaż wszystkich klientów i dostawców ({count})',
    'gstF5.invoiceNowData.confirm.showFirst':
      'Pokaż tylko pierwszych {count} klientów i dostawców',
    'gstF5.invoiceNowData.confirm.suppliers.showAll':
      'Pokaż wszystkich dostawców ({count})',
    'gstF5.invoiceNowData.confirm.suppliers.showFirst':
      'Pokaż tylko pierwszych {count} dostawców',
    'gstF5.invoiceNowData.confirm.wayOwner':
      'Potwierdzasz każdy numer UEN na podstawie oryginalnej faktury; agent nie może tego zrobić.',
    'gstF5.invoiceNowData.confirm.wayViewer':
      'Właściciel potwierdza każdy numer UEN na podstawie oryginalnej faktury.',
    'gstF5.invoiceNowData.confirm.link': 'Potwierdź UEN',
    'gstF5.invoiceNowData.confirm.linkLabel': 'Potwierdź UEN dla {party}',
    'gstF5.invoiceNowData.confirm.rowLack.customer.one':
      'Brak numeru UEN klienta: dokument zaksięgowano, zanim Pacioli zaczął zapisywać numery UEN.',
    'gstF5.invoiceNowData.confirm.rowLack.customer.few':
      'Brak numeru UEN klienta: te dokumenty zaksięgowano, zanim Pacioli zaczął zapisywać numery UEN.',
    'gstF5.invoiceNowData.confirm.rowLack.customer.many':
      'Brak numeru UEN klienta: te dokumenty zaksięgowano, zanim Pacioli zaczął zapisywać numery UEN.',
    'gstF5.invoiceNowData.confirm.rowLack.customer.other':
      'Brak numeru UEN klienta: te dokumenty zaksięgowano, zanim Pacioli zaczął zapisywać numery UEN.',
    'gstF5.invoiceNowData.confirm.rowLack.supplier.one':
      'Brak numeru UEN dostawcy: dokument zaksięgowano, zanim Pacioli zaczął zapisywać numery UEN.',
    'gstF5.invoiceNowData.confirm.rowLack.supplier.few':
      'Brak numeru UEN dostawcy: te dokumenty zaksięgowano, zanim Pacioli zaczął zapisywać numery UEN.',
    'gstF5.invoiceNowData.confirm.rowLack.supplier.many':
      'Brak numeru UEN dostawcy: te dokumenty zaksięgowano, zanim Pacioli zaczął zapisywać numery UEN.',
    'gstF5.invoiceNowData.confirm.rowLack.supplier.other':
      'Brak numeru UEN dostawcy: te dokumenty zaksięgowano, zanim Pacioli zaczął zapisywać numery UEN.',
    'gstF5.invoiceNowData.showAll': 'Pokaż wszystkie ({count})',
    'gstF5.invoiceNowData.showFirst': 'Pokaż tylko pierwsze {count}',
    'gstF5.invoiceNowData.notListed.one':
      'Jeszcze {count} dokument nie jest tu wymieniony. Agent może go wymienić.',
    'gstF5.invoiceNowData.notListed.few':
      'Jeszcze {count} dokumenty nie są tu wymienione. Agent może je wymienić.',
    'gstF5.invoiceNowData.notListed.many':
      'Jeszcze {count} dokumentów nie jest tu wymienionych. Agent może je wymienić.',
    'gstF5.invoiceNowData.notListed.other':
      'Jeszcze {count} dokumentu nie jest tu wymienione. Agent może je wymienić.',
    'gstF5.invoiceNowData.notListedViewer.one':
      'Jeszcze {count} dokument nie jest tu wymieniony. Agent może go wymienić.',
    'gstF5.invoiceNowData.notListedViewer.few':
      'Jeszcze {count} dokumenty nie są tu wymienione. Agent może je wymienić.',
    'gstF5.invoiceNowData.notListedViewer.many':
      'Jeszcze {count} dokumentów nie jest tu wymienionych. Agent może je wymienić.',
    'gstF5.invoiceNowData.notListedViewer.other':
      'Jeszcze {count} dokumentu nie jest tu wymienione. Agent może je wymienić.',
    'gstF5.invoiceNowData.outOfScope':
      'Poza zakresem InvoiceNow: {count} ({reasons}).',
    'gstF5.invoiceNowData.reasonCount': '{reason} {count}',
    'gstF5.invoiceNowData.reason.outOfScopeSupply':
      'sprzedaż poza zakresem GST',
    'gstF5.invoiceNowData.reason.reverseCharge': 'odwrotne obciążenie',
    'gstF5.invoiceNowData.reason.exemptPurchase': 'zakup zwolniony',
    'gstF5.invoiceNowData.reason.outOfScopePurchase': 'zakup poza zakresem GST',
    'gstF5.invoiceNowData.reason.nonRegisteredSupplier':
      'dostawca niezarejestrowany w GST',
    'gstF5.invoiceNowData.reason.blockedInputTax':
      'podatek naliczony bez prawa do odliczenia',
    'gstF5.invoiceNowData.reason.importPermit': 'pozwolenie importowe',
    'gstF5.invoiceNowData.reason.unknown': 'inne',
    'gstF5.invoiceNowData.notChecked': 'Niesprawdzone: {parts}.',
    'gstF5.invoiceNowData.drafts.one': '{count} szkic',
    'gstF5.invoiceNowData.drafts.few': '{count} szkice',
    'gstF5.invoiceNowData.drafts.many': '{count} szkiców',
    'gstF5.invoiceNowData.drafts.other': '{count} szkicu',
    'gstF5.invoiceNowData.cancelled.one': '{count} anulowana',
    'gstF5.invoiceNowData.cancelled.few': '{count} anulowane',
    'gstF5.invoiceNowData.cancelled.many': '{count} anulowanych',
    'gstF5.invoiceNowData.cancelled.other': '{count} anulowanej',
    'gstF5.invoiceNowData.lack.companyNoUen': 'Twoja firma nie ma numeru UEN.',
    'gstF5.invoiceNowData.lack.companyNoPeppolId':
      'Twoja firma nie ma identyfikatora Peppol.',
    'gstF5.invoiceNowData.lack.companyPeppolIdForm':
      'Identyfikator Peppol Twojej firmy nie ma formatu IMDA.',
    'gstF5.invoiceNowData.lack.companyNoAddress': 'Twoja firma nie ma adresu.',
    'gstF5.invoiceNowData.lack.companyNoAddressFixed':
      'Twoja firma nie miała adresu, gdy dokument zaksięgowano.',
    'gstF5.invoiceNowData.lack.companyNoStreet':
      'W adresie Twojej firmy brakuje ulicy.',
    'gstF5.invoiceNowData.lack.companyNoStreetFixed':
      'W adresie Twojej firmy brakowało ulicy, gdy dokument zaksięgowano.',
    'gstF5.invoiceNowData.lack.companyNoPostalCode':
      'W adresie Twojej firmy brakuje kodu pocztowego.',
    'gstF5.invoiceNowData.lack.companyNoPostalCodeFixed':
      'W adresie Twojej firmy brakowało kodu pocztowego, gdy dokument zaksięgowano.',
    'gstF5.invoiceNowData.lack.companyNoCountry':
      'W adresie Twojej firmy brakuje kraju.',
    'gstF5.invoiceNowData.lack.companyNoCountryFixed':
      'W adresie Twojej firmy brakowało kraju, gdy dokument zaksięgowano.',
    'gstF5.invoiceNowData.lack.partyNoName.customer': 'Nie wskazano klienta.',
    'gstF5.invoiceNowData.lack.partyNoAddress.customer':
      'Klient nie ma adresu.',
    'gstF5.invoiceNowData.lack.partyNoAddress.customerFixed':
      'Klient nie miał adresu, gdy dokument zaksięgowano.',
    'gstF5.invoiceNowData.lack.partyNoStreet.customer':
      'W adresie klienta brakuje ulicy.',
    'gstF5.invoiceNowData.lack.partyNoStreet.customerFixed':
      'W adresie klienta brakowało ulicy, gdy dokument zaksięgowano.',
    'gstF5.invoiceNowData.lack.partyNoPostalCode.customer':
      'W adresie klienta brakuje kodu pocztowego.',
    'gstF5.invoiceNowData.lack.partyNoPostalCode.customerFixed':
      'W adresie klienta brakowało kodu pocztowego, gdy dokument zaksięgowano.',
    'gstF5.invoiceNowData.lack.partyNoCountry.customer':
      'W adresie klienta brakuje kraju.',
    'gstF5.invoiceNowData.lack.partyNoCountry.customerFixed':
      'W adresie klienta brakowało kraju, gdy dokument zaksięgowano.',
    'gstF5.invoiceNowData.lack.partyNoName.supplier': 'Nie wskazano dostawcy.',
    'gstF5.invoiceNowData.lack.partyNoAddress.supplier':
      'Dostawca nie ma adresu.',
    'gstF5.invoiceNowData.lack.partyNoAddress.supplierFixed':
      'Dostawca nie miał adresu, gdy dokument zaksięgowano.',
    'gstF5.invoiceNowData.lack.partyNoStreet.supplier':
      'W adresie dostawcy brakuje ulicy.',
    'gstF5.invoiceNowData.lack.partyNoStreet.supplierFixed':
      'W adresie dostawcy brakowało ulicy, gdy dokument zaksięgowano.',
    'gstF5.invoiceNowData.lack.partyNoPostalCode.supplier':
      'W adresie dostawcy brakuje kodu pocztowego.',
    'gstF5.invoiceNowData.lack.partyNoPostalCode.supplierFixed':
      'W adresie dostawcy brakowało kodu pocztowego, gdy dokument zaksięgowano.',
    'gstF5.invoiceNowData.lack.partyNoCountry.supplier':
      'W adresie dostawcy brakuje kraju.',
    'gstF5.invoiceNowData.lack.partyNoCountry.supplierFixed':
      'W adresie dostawcy brakowało kraju, gdy dokument zaksięgowano.',
    'gstF5.invoiceNowData.lack.supplierNoGstNumber':
      'Dostawca nie ma numeru rejestracji GST.',
    'gstF5.invoiceNowData.lack.customerGstNumberNotSigned':
      'Numer rejestracji GST klienta nie został zapisany z dokumentem, gdy go zaksięgowano.',
    'gstF5.invoiceNowData.lack.customerNoGstNumber':
      'Klient nie ma numeru rejestracji GST, którego wymaga sprzedaż rozliczana przez nabywcę.',
    'gstF5.invoiceNowData.lack.noExchangeRate':
      'Dokument jest w innej walucie i nie ma kursu, więc nie da się wyliczyć jego sum w SGD.',
    'gstF5.invoiceNowData.lack.lineNoGstCode.one':
      'Wiersz {lines} nie ma kodu GST.',
    'gstF5.invoiceNowData.lack.lineNoGstCode.few':
      'Wiersze {lines} nie mają kodu GST.',
    'gstF5.invoiceNowData.lack.lineNoGstCode.many':
      'Wiersze {lines} nie mają kodu GST.',
    'gstF5.invoiceNowData.lack.lineNoGstCode.other':
      'Wiersze {lines} nie mają kodu GST.',
    'gstF5.invoiceNowData.lack.lineNotSgGstCode.one':
      'Wiersz {lines} ma szablon podatkowy, który nie jest kodem GST IRAS.',
    'gstF5.invoiceNowData.lack.lineNotSgGstCode.few':
      'Wiersze {lines} mają szablon podatkowy, który nie jest kodem GST IRAS.',
    'gstF5.invoiceNowData.lack.lineNotSgGstCode.many':
      'Wiersze {lines} mają szablon podatkowy, który nie jest kodem GST IRAS.',
    'gstF5.invoiceNowData.lack.lineNotSgGstCode.other':
      'Wiersze {lines} mają szablon podatkowy, który nie jest kodem GST IRAS.',
    'gstF5.invoiceNowData.lack.lineNoItemName.one':
      'Wiersz {lines} nie ma nazwy pozycji.',
    'gstF5.invoiceNowData.lack.lineNoItemName.few':
      'Wiersze {lines} nie mają nazwy pozycji.',
    'gstF5.invoiceNowData.lack.lineNoItemName.many':
      'Wiersze {lines} nie mają nazwy pozycji.',
    'gstF5.invoiceNowData.lack.lineNoItemName.other':
      'Wiersze {lines} nie mają nazwy pozycji.',
    'gstF5.invoiceNowData.lack.lineNegative.one':
      'Wiersz {lines} ma ujemną cenę lub ilość, czego faktura nie może zawierać.',
    'gstF5.invoiceNowData.lack.lineNegative.few':
      'Wiersze {lines} mają ujemną cenę lub ilość, czego faktura nie może zawierać.',
    'gstF5.invoiceNowData.lack.lineNegative.many':
      'Wiersze {lines} mają ujemną cenę lub ilość, czego faktura nie może zawierać.',
    'gstF5.invoiceNowData.lack.lineNegative.other':
      'Wiersze {lines} mają ujemną cenę lub ilość, czego faktura nie może zawierać.',
    'gstF5.invoiceNowData.lack.partyNoLegalId.customer':
      'Klient nie miał numeru UEN, gdy dokument zaksięgowano.',
    'gstF5.invoiceNowData.lack.partyNoLegalId.supplier':
      'Dostawca nie miał numeru UEN, gdy dokument zaksięgowano.',
    'gstF5.invoiceNowData.lack.partyLegalIdNotConfirmed.customer':
      'Brak numeru UEN klienta: dokument zaksięgowano, zanim Pacioli zaczął zapisywać numery UEN.',
    'gstF5.invoiceNowData.lack.partyLegalIdNotConfirmed.supplier':
      'Brak numeru UEN dostawcy: dokument zaksięgowano, zanim Pacioli zaczął zapisywać numery UEN.',
    'gstF5.invoiceNowData.lack.noUuid':
      'Dokument nie ma identyfikatora UUID, który powinien mieć każdy zaksięgowany dokument. Zgłoś to jako błąd Pacioli.',
    'gstF5.invoiceNowData.lack.lineNoUnitCode.one':
      'Wiersz {lines} ma jednostkę bez kodu jednostki UN/ECE.',
    'gstF5.invoiceNowData.lack.lineNoUnitCode.few':
      'Wiersze {lines} mają jednostki bez kodu jednostki UN/ECE.',
    'gstF5.invoiceNowData.lack.lineNoUnitCode.many':
      'Wiersze {lines} mają jednostki bez kodu jednostki UN/ECE.',
    'gstF5.invoiceNowData.lack.lineNoUnitCode.other':
      'Wiersze {lines} mają jednostki bez kodu jednostki UN/ECE.',
    'gstF5.invoiceNowData.lack.lineRateMismatch.one':
      'Wiersz {lines} zaksięgowano z GST według innej stawki niż stawka jego kodu. Księgowy wskaże, jakiego szablonu GST użyć w korekcie.',
    'gstF5.invoiceNowData.lack.lineRateMismatch.few':
      'Wiersze {lines} zaksięgowano z GST według innych stawek niż stawki ich kodów. Księgowy wskaże, jakiego szablonu GST użyć w korekcie.',
    'gstF5.invoiceNowData.lack.lineRateMismatch.many':
      'Wiersze {lines} zaksięgowano z GST według innych stawek niż stawki ich kodów. Księgowy wskaże, jakiego szablonu GST użyć w korekcie.',
    'gstF5.invoiceNowData.lack.lineRateMismatch.other':
      'Wiersze {lines} zaksięgowano z GST według innych stawek niż stawki ich kodów. Księgowy wskaże, jakiego szablonu GST użyć w korekcie.',
    'gstF5.invoiceNowData.lack.lineRateMismatchFact.one':
      'Wiersz {lines} zaksięgowano z GST według innej stawki niż stawka jego kodu.',
    'gstF5.invoiceNowData.lack.lineRateMismatchFact.few':
      'Wiersze {lines} zaksięgowano z GST według innych stawek niż stawki ich kodów.',
    'gstF5.invoiceNowData.lack.lineRateMismatchFact.many':
      'Wiersze {lines} zaksięgowano z GST według innych stawek niż stawki ich kodów.',
    'gstF5.invoiceNowData.lack.lineRateMismatchFact.other':
      'Wiersze {lines} zaksięgowano z GST według innych stawek niż stawki ich kodów.',
    'gstF5.invoiceNowData.lack.unknown':
      'Brakuje czegoś, czego wymaga InvoiceNow.',
    // issue 99 (task 99): Schedule C.
    'nav.scheduleC': 'Schedule C',
    'nav.form1120': 'Formularz 1120',
    'nav.form1120s': 'Formularz 1120-S',
    'nav.form1065': 'Formularz 1065',
    'scheduleC.title': 'Schedule C (formularz 1040)',
    'scheduleC.preview': 'Podgląd: do sprawdzenia przez amerykańskiego doradcę podatkowego. To nie jest zeznanie. Pacioli nigdy nie składa zeznań podatkowych.',
    'f1120.title': 'Formularz 1120 (zeznanie podatkowe amerykańskiej spółki kapitałowej)',
    'f1120.formYear': 'Formularz 1120 {year}: zeznanie podatkowe amerykańskiej spółki kapitałowej',
    'f1120.shortYear': 'Ten rok podatkowy ma {months} mies. ({from} – {to}), a nie 12. Sposób rozliczenia ustala Twój doradca.',
    'f1120.notFinal': 'Niezamknięte',
    'f1120.notFinalWhy': 'Konta bez wiersza: {n}. Wiersz 28 nie jest ostateczny, dopóki każde z nich nie trafi do wiersza.',
    'f1120.badDepreciation': 'Wpisz kwotę w dolarach, np. 7000 lub 7000.00, albo zostaw puste.',
    'f1120.taxDepreciationGiven': 'Wiersz 20 korzysta z amortyzacji podatkowej z linku, tylko w tym widoku: {amount}. Amortyzacja z ksiąg jest uzgadniana na Schedule M-1 (wiersz 5a lub 8a).',
    'f1120.useBooksDepreciation': 'Użyj amortyzacji z ksiąg',
    // issue 143 (task set4): the tax depreciation card, saved per year.
    'taxDep.title': 'Amortyzacja podatkowa za {year}',
    'taxDep.saved': 'Wiersz {line} korzysta z kwoty zapisanej za {year}: {amount}.',
    'taxDep.savedFrom': 'Źródło: {source} · Zapisano {date}',
    'taxDep.fromLink': 'Wiersz {line} korzysta z kwoty {amount} z linku, tylko w tym widoku.',
    'taxDep.fromLinkSaved': 'Kwota zapisana za {year} to {amount}.',
    'taxDep.fromLinkNone': 'Za {year} nic nie zapisano.',
    'taxDep.none': 'Wiersz {line} korzysta z amortyzacji z ksiąg: za {year} nie zapisano amortyzacji podatkowej.',
    'taxDep.useSaved': 'Użyj zapisanej kwoty',
    'taxDep.set': 'Ustaw',
    'taxDep.change': 'Zmień',
    'taxDep.choose': 'Z czego korzysta wiersz {line}',
    'taxDep.choiceFigure': 'Kwota z formularza 4562',
    'taxDep.choiceBooks': 'Amortyzacja z ksiąg (nic nie zapisano)',
    'taxDep.amount': 'Amortyzacja podatkowa',
    'taxDep.amountHelp': 'Amortyzacja za rok z formularza 4562, pomniejszona o wykazaną na formularzu 1125-A lub 8825.',
    'taxDep.source': 'Skąd pochodzi',
    'taxDep.sourceExample': 'Formularz 4562 za {year}, od naszego doradcy',
    'taxDep.aaa': 'Zapisanie zmienia AAA przenoszone na lata po {year}.',
    'taxDep.save': 'Zapisz',
    'taxDep.cancel': 'Anuluj',
    'taxDep.savedNotice': 'Zapisano. Oba formularze, ich wydruk i plik CSV oraz Twój agent używają kwoty {amount} za {year}, dopóki jej nie zmienisz.',
    'taxDep.clearedNotice': 'Usunięto: wiersz {line} korzysta z amortyzacji z ksiąg za {year}. Wcześniej była to kwota {amount}, źródło: {source}.',
    'taxDep.sameNotice': 'Nic się nie zmieniło: rok {year} już z tego korzysta.',
    'taxDep.needAmount': 'Wpisz kwotę w dolarach, np. 7000 lub 7000.00.',
    'taxDep.needSource': 'Podaj, skąd pochodzi kwota, na przykład formularz 4562 za {year}.',
    'taxDep.sourceTooLong': 'Źródło może mieć najwyżej 140 znaków.',
    'taxDep.notOwner': 'Tylko właściciel zapisuje tę kwotę. Kwota wpisana tutaj dotyczy tylko tego widoku.',
    'taxDep.forThisView': 'Amortyzacja podatkowa dla tego widoku',
    'taxDep.show': 'Pokaż',
    'taxDep.reason': 'Amortyzacja podatkowa za {year} ustawiona na stronie formularza',
    'settings.taxDep.title': 'Amortyzacja podatkowa (formularz {form})',
    'settings.taxDep.what': 'Zapisywana na stronie formularza {form}, osobno za każdy rok: suma z formularza 4562, której wiersz {line} używa zamiast amortyzacji z ksiąg.',
    'settings.taxDep.value': '{year}: {amount}',
    'settings.taxDep.earlier.one': '(i {count} wcześniejszy rok)',
    'settings.taxDep.earlier.few': '(i {count} wcześniejsze lata)',
    'settings.taxDep.earlier.many': '(i {count} wcześniejszych lat)',
    'settings.taxDep.earlier.other': '(i {count} wcześniejszego roku)',
    'settings.taxDep.unset': 'Nic nie zapisano',
    'settings.taxDep.open': 'Formularz {form}',
    // issue 120 (task cs1): Singapore's Form C-S account lists row.
    'settings.group.lenders': 'Kredytodawcy',
    'settings.covenants.intro': 'Czego każdy kredytodawca wymaga od Twoich ksiąg (kowenanty). Zmieniasz je tylko Ty. Raport dla kredytodawcy sprawdza je na koniec wybranego przez Ciebie miesiąca, a tygodniowy raport mówi, gdy któryś nie został spełniony lub prognozowana gotówka spada poniżej minimum kredytodawcy.',
    'settings.covenants.title': 'Kowenanty z {lender}',
    'settings.covenants.add': 'Dodaj kowenanty kredytodawcy',
    'settings.covenants.what': 'Minimalna gotówka, płynność bieżąca, płynność szybka, zadłużenie do kapitału własnego i pokrycie obsługi długu: czego wymaga kredytodawca i jak często to sprawdza.',
    'settings.covenants.none': 'Nie dodano',
    'settings.covenants.savedOn': 'Zapisano {day} ({id})',
    'settings.covenants.lender': 'Kredytodawca',
    'settings.covenants.lenderFixed': 'Inna nazwa to inny kredytodawca: dodaj go jako nowego.',
    'settings.covenants.measures': 'Co sprawdza kredytodawca',
    'settings.covenants.measuresHelp': 'Zaznacz każdy kowenant z umowy kredytu, z jego limitem i częstotliwością sprawdzania.',
    'settings.covenants.measure.minimumCash': 'Minimalna gotówka',
    'settings.covenants.measure.currentRatio': 'Wskaźnik płynności bieżącej',
    'settings.covenants.measure.quickRatio': 'Wskaźnik płynności szybkiej',
    'settings.covenants.measure.debtToEquity': 'Zadłużenie do kapitału własnego',
    'settings.covenants.measure.dscr': 'Pokrycie obsługi długu (DSCR)',
    'settings.covenants.atLeast': 'co najmniej',
    'settings.covenants.atMost': 'co najwyżej',
    'settings.covenants.comparatorOf': '{measure}: co najmniej czy co najwyżej',
    'settings.covenants.thresholdOf': '{measure}: limit',
    'settings.covenants.frequencyOf': '{measure}: jak często jest sprawdzany',
    'settings.covenants.frequency.monthly': 'sprawdzany co miesiąc',
    'settings.covenants.frequency.quarterly': 'sprawdzany co kwartał',
    'settings.covenants.frequency.annually': 'sprawdzany co rok',
    'settings.covenants.basisLabel': 'Zadłużenie do kapitału: liczony dług',
    'settings.covenants.basis.totalLiabilities': 'wszystkie zobowiązania',
    'settings.covenants.basis.borrowings': 'tylko kredyty',
    'settings.covenants.unread': 'Nie udało się odczytać planu kont. Zamknij i otwórz wiersz, aby spróbować ponownie.',
    'settings.covenants.otherAccounts': 'Inne konta (opcjonalnie)',
    'settings.covenants.list.loanAccounts': 'Konta kredytów',
    'settings.covenants.list.interestAccounts': 'Konta odsetek',
    'settings.covenants.list.incomeTaxAccounts': 'Konta podatku dochodowego',
    'settings.covenants.list.depreciationAccounts': 'Konta amortyzacji środków trwałych',
    'settings.covenants.list.amortisationAccounts': 'Konta amortyzacji wartości niematerialnych',
    'settings.covenants.listHelp.loanAccounts': 'Gdzie są kredyty tego kredytodawcy.',
    'settings.covenants.listHelp.interestAccounts': 'Gdzie księgowane są odsetki od tych kredytów.',
    'settings.covenants.listHelp.incomeTaxAccounts': 'Zostaw puste, aby użyć kont typu Podatek.',
    'settings.covenants.listHelp.depreciationAccounts': 'Zostaw puste, aby użyć kont typu Amortyzacja.',
    'settings.covenants.listHelp.amortisationAccounts': 'Tylko jeśli kredytodawca dolicza amortyzację wartości niematerialnych.',
    'settings.covenants.group': '{name} (grupa)',
    'settings.covenants.listHelpVn.incomeTaxAccounts': 'Pozostaw puste, aby użyć konta 821 (koszt podatku dochodowego).',
    'settings.covenants.listHelpVn.depreciationAccounts': 'Pozostaw puste, aby użyć konta 214: amortyzacji, którą każdy zapis księguje na nim po stronie Ma, w parze z kosztem.',
    'settings.covenants.stale': 'Zapisane, ale teraz nie ma ich w planie kont: {names}. Odznacz je lub zapisz ponownie bez nich.',
    'settings.covenants.debtService': 'Spłaty w ciągu najbliższych 12 miesięcy (opcjonalnie)',
    'settings.covenants.debtServiceHelp': 'Kapitał i odsetki z harmonogramu spłat oraz dzień, w którym je podano. Pokazywane jako prognoza, nie z ksiąg.',
    'settings.covenants.debtServiceAmount': 'Kwota',
    'settings.covenants.debtServiceOn': 'Podano dnia',
    'settings.covenants.note': 'Notatka (opcjonalnie)',
    'settings.covenants.saved': 'Zapisano ({id}).',
    'settings.covenants.term': '{measure} {comparator} {threshold}, {frequency}',
    'settings.covenants.groupMeaning': 'Grupa (oznaczona „grupa”) liczy każde konto pod nią, także dodane później.',
    'settings.covenants.termBasis': '{measure} {comparator} {threshold} ({basis}), {frequency}',
    'settings.covenants.problem.notNumber': 'Wpisz liczbę, np. {example}.',
    'settings.covenants.problem.twoWays': 'Tę liczbę można odczytać na dwa sposoby. Wpisz {grouped} dla liczby całkowitej albo {decimal} dla ułamka.',
    'settings.covenants.problem.tooManyDecimals': 'Najwyżej 6 miejsc po przecinku.',
    'settings.covenants.problem.tooLong': 'Ta liczba jest za długa.',
    'settings.covenants.readAs': 'Odczytano jako {value}',
    'settings.covenants.ticked': 'Zaznaczone: {names}',
    'settings.covenants.nothingTicked': 'Nic nie zaznaczono',
    'settings.covenants.lineNone': 'Nic nie jest sprawdzane',
    'settings.covenants.lineUnreadable': 'Zapisanych warunków nie da się odczytać, więc nic nie jest sprawdzane: zmień je i zapisz ponownie',
    'settings.covenants.problem.noLender': 'Podaj nazwę kredytodawcy.',
    'settings.covenants.problem.takenLender': 'Ten kredytodawca już tu jest: zmień jego własny wiersz.',
    'settings.covenants.problem.notPositive': 'Podaj liczbę większą od 0, np. {example}.',
    'settings.covenants.problem.needsAccounts': 'Zaznacz co najmniej jedno konto w polu „{list}”: zaznaczone kowenanty je odczytują.',
    'settings.covenants.problem.noDate': 'Podaj dzień, w którym podano spłaty.',
    'settings.covenants.refused.notInChart': '„{name}” nie ma teraz w planie kont. Odznacz je i zapisz ponownie.',
    'settings.covenants.refused.rootType': '„{name}” nie może być w polu „{list}”.',
    'settings.covenants.refused.measureTwice': 'Kowenant jest zaznaczony dwa razy.',
    'settings.covenants.refused.basisOnlyDebt': 'Podstawę ma tylko zadłużenie do kapitału własnego.',
    'settings.covenants.refused.needsAccounts': 'Zaznacz co najmniej jedno konto w polu „{list}”: zaznaczone kowenanty je odczytują.',
    'settings.sgCit.title': 'Listy kont do formularza C-S',
    'settings.sgCit.what': 'Które konta część B formularza C-S dolicza lub odejmuje. Agent używa tych list w każdym roku, chyba że na jedną odpowiedź poprosisz inaczej.',
    'settings.sgCit.line.nonDeductible': 'Niepodlegające odliczeniu: {list}',
    'settings.sgCit.line.nonTaxable': 'Niepodlegające opodatkowaniu: {list}',
    'settings.sgCit.line.separateSource': 'Odrębne źródło: {list}',
    'settings.sgCit.savedOn': '(zapisano {date})',
    'settings.sgCit.none': 'brak',
    'settings.sgCit.list.nonDeductible': 'Konta kosztów niepodlegających odliczeniu',
    'settings.sgCit.list.nonTaxable': 'Konta przychodów niepodlegających opodatkowaniu',
    'settings.sgCit.list.separateSource': 'Konta przychodów z odrębnego źródła',
    'settings.sgCit.help.nonDeductible': 'Koszty, które zeznanie dolicza (pozycja 4): kary, wydatki prywatne, koszty samochodu z tablicą S oraz koszty przynoszące czynsz lub odsetki. Nie ma tu Tax Expenses: zeznanie już je dolicza.',
    'settings.sgCit.help.nonTaxable': 'Przychody, które zeznanie odejmuje (pozycja 3), np. zysk ze sprzedaży środka trwałego lub dotacja niepodlegająca opodatkowaniu. Tylko przychody spoza Direct Income.',
    'settings.sgCit.help.separateSource': 'Przychody opodatkowane jako odrębne źródło (pozycja 2), obok odsetek, np. czynsz. Tylko przychody spoza Direct Income.',
    'settings.sgCit.listIn.nonDeductible': '„koszty nieodliczane”',
    'settings.sgCit.listIn.nonTaxable': '„przychody nieopodatkowane”',
    'settings.sgCit.listIn.separateSource': '„odrębne źródło”',
    'settings.sgCit.inOther': 'Już na liście {list}',
    'settings.sgCit.stale': 'Zapisane, ale nie należą już do kont, które ta lista może zawierać (zmieniono nazwę, usunięto lub przeniesiono je w planie kont): {names}.',
    'settings.sgCit.quoted': '„{name}”',
    'settings.sgCit.disabledMark': '{name} (wyłączone)',
    'settings.sgCit.leaveOut': 'Pomiń {names}',
    'settings.sgCit.unread': 'Nie udało się odczytać planu kont, więc nie można tu zaznaczyć kont. Anuluj i otwórz ponownie, aby spróbować jeszcze raz.',
    'settings.sgCit.noAccounts': 'W planie kont nie ma konta tego rodzaju.',
    'settings.sgCit.saved': 'Zapisano. Zarejestrowano jako {id}.',
    'settings.sgCit.refused.notInChart': '„{name}” nie ma już w planie kont. Pomiń je albo zaznacz konto, którym się stało.',
    'settings.sgCit.refused.notExpense': '„{name}” nie jest kontem kosztów. Ta lista zawiera tylko konta kosztów.',
    'settings.sgCit.refused.notIncome': '„{name}” nie jest kontem przychodów. Ta lista zawiera tylko konta przychodów.',
    'settings.sgCit.refused.taxExpenses': '„{name}” to Tax Expenses, należy do tej grupy lub ją obejmuje, a zeznanie już je dolicza. Zaznacz inne konta kosztów.',
    'settings.sgCit.refused.directIncome': '„{name}” to Direct Income (przychody z działalności), należy do tej grupy lub ją obejmuje. Zaznacz konta przychodów spoza tej grupy.',
    'settings.sgCit.refused.twoLists': '„{name}” jest też na liście {other}: konto może być tylko na jednej liście. Usuń je z jednej z nich.',
    'f1120.taxDepreciationSaved': 'Wiersz 20 korzysta z amortyzacji podatkowej zapisanej za {year}: {amount}. Amortyzacja z ksiąg jest uzgadniana na Schedule M-1 (wiersz 5a lub 8a).',
    'f1120.taxDepreciationNone': 'Wiersz 20 korzysta z amortyzacji z ksiąg: za {year} nie zapisano ani nie podano amortyzacji podatkowej.',
    'f1120s.taxDepreciationSaved': 'Wiersz 14 korzysta z amortyzacji podatkowej zapisanej za {year}: {amount}. Amortyzacja z ksiąg jest uzgadniana na Schedule M-1.',
    'f1120s.taxDepreciationNone': 'Wiersz 14 korzysta z amortyzacji z ksiąg: za {year} nie zapisano ani nie podano amortyzacji podatkowej.',
    'f1120.page1Title': 'Strona 1: przychody i odliczenia',
    'f1120.mealsTitle': 'Posiłki (wiersz 26)',
    'f1120.meals': 'Posiłki: {total}, z czego {percent}% podlega odliczeniu ({deductible}); {notDeductible} nie.',
    'f1120.tieTitle': 'Wiersz 28 a księgi',
    'f1120.tie': 'Dochód netto według ksiąg wynosi {books}; wiersz 28 to {line28}.',
    'f1120.diff.outside': '{account}: {amount}, nigdy na formularzu 1120.',
    'f1120.diff.meals': 'Posiłki: {amount}, czyli {percent}%, które nie podlega odliczeniu.',
    'f1120.diff.unmapped': '{account}: {amount}, jeszcze bez wiersza.',
    'f1120.diff.any': '{account}: {amount}.',
    'f1120.diff.depreciationMore': 'Amortyzacja podatkowa: o {amount} wyższa niż w księgach, więc wiersz 28 jest o tyle niższy.',
    'f1120.diff.depreciationLess': 'Amortyzacja podatkowa: o {amount} niższa niż w księgach, więc wiersz 28 jest o tyle wyższy.',
    'f1120.ties': 'Każda różnica jest wyjaśniona.',
    'f1120.tieNotFinal': 'Wiersz 28 pomija konta bez wiersza, więc nie jest ostateczny: będzie, gdy każde trafi do wiersza.',
    'f1120.tieMiss.more': 'Wiersz 28 jest o {amount} wyższy niż dochód netto według ksiąg z wymienionymi różnicami i tego jeszcze nie wyjaśniono.',
    'f1120.tieMiss.less': 'Wiersz 28 jest o {amount} niższy niż dochód netto według ksiąg z wymienionymi różnicami i tego jeszcze nie wyjaśniono.',
    'f1120.unmappedTitle': 'Konta bez wiersza',
    'f1120.unmappedWhy': 'Pacioli ich nie zgaduje. Poproś agenta, by przypisał każde do wiersza, albo zostaw to doradcy.',
    'f1120.outsideTitle': 'Nigdy na formularzu 1120',
    'f1120.schedulesTitle': 'Wymagane załączniki',
    'f1120.schedules.required': 'Wymagane są Schedule L, M-1 i M-2.',
    'f1120.schedules.small': 'Przychody razem i aktywa razem są poniżej {limit}: odpowiedź na pytanie 13 Schedule K to Tak, a Schedule L, M-1 i M-2 nie są wymagane (pokazane mimo to). Pytanie 13 dotyczy wypłat pieniężnych w roku, {cash}, i wartości księgowej wypłat w postaci majątku, {property}.',
    'f1120.schedules.m3': 'Aktywa razem na koniec roku wynoszą {limit} lub więcej: wymagany jest Schedule M-3 zamiast Schedule M-1 oraz Schedule L i M-2. Pacioli nie sporządza Schedule M-3.',
    'f1120.scheduleLTitle': 'Schedule L: bilanse według ksiąg',
    'f1120.col.beginning': 'Początek roku',
    'f1120.col.end': 'Koniec roku',
    'f1120.net': 'netto {amount}',
    'f1120.lTies': 'Aktywa razem równają się sumie zobowiązań i kapitału na obie daty.',
    'f1120.scheduleM1Title': 'Schedule M-1: od ksiąg do zeznania',
    'f1120.m3Instead': 'Ta spółka składa zamiast tego Schedule M-3; Pacioli nie sporządza M-3.',
    'f1120.onLine': 'Wiersz {line}: {amount}',
    'f1120.onScheduleLine': '{schedule}, wiersz {line}: {amount}',
    'f1120.onScheduleColumn': '{schedule}, kolumna ({column}): {amount}',
    'f1120.m1Ties': 'Wiersz 10 równa się wierszowi 28 strony 1.',
    'f1120.m1Miss.more': 'Wiersz 10 jest o {amount} wyższy niż wiersz 28 strony 1.',
    'f1120.m1Miss.less': 'Wiersz 10 jest o {amount} niższy niż wiersz 28 strony 1.',
    'f1120.m1Unmapped': 'Konta bez wiersza są w dochodzie według ksiąg, ale nie na stronie 1: wybierz dla nich wiersze.',
    'f1120.scheduleM2Title': 'Schedule M-2: niepodzielony zysk zatrzymany',
    'f1120.m2Item': 'Wiersz {line}: {date}, {account}, {amount} ({reference})',
    'f1120.m2NotCounted': 'Nieliczone w tym roku',
    'f1120.m2Ties': 'Wiersz 8 równa się wierszowi 25 Schedule L na koniec roku.',
    'f1120.m2Miss.more': 'Wiersz 8 jest o {amount} wyższy niż wiersz 25 Schedule L na koniec roku.',
    'f1120.m2Miss.less': 'Wiersz 8 jest o {amount} niższy niż wiersz 25 Schedule L na koniec roku.',
    'f1120.fromLastYearTitle': 'Uchwalone przed tym rokiem, wypłacone w nim',
    'f1120.payment': '{date}: {amount} ({reference})',
    'f1120.estimatedTitle': 'Zapłacony podatek szacunkowy (Schedule J, wiersz 14)',
    'f1120.noTaxAccount': 'Nie wskazano konta federalnego podatku dochodowego, więc żadna wpłata nie jest liczona: zapytaj agenta, które konto je zawiera.',
    'f1120.afterFourth': 'po 4. racie',
    'f1120.installmentN': 'rata {n}',
    'f1120.installmentLine': 'Rata {n}: termin {due}, zapłacono {paid}',
    'f1120.movedFrom': 'Na formularzu {printed}; przesunięty poza weekend lub święto.',
    'f1120.estimatedTotal': 'Wiersz 14: {amount}',
    'f1120.earlierYearTitle': 'Zapłacone na podatek za wcześniejszy rok: nie wiersz 14',
    'f1120.toExpenseTitle': 'Zaksięgowane wprost w koszty: nie w wierszu 14',
    'f1120.toExpenseWhy': 'Wpłata zaksięgowana w koszty nie jest traktowana jako wpłata podatku szacunkowego. Przenieś ją na konto aktywów, np. Prepaid Federal Income Tax, albo wpisze ją doradca.',
    'f1120.preparer.lines-29a-36': 'Wiersze 29a–36',
    'f1120.preparer.schedule-j-line-13': 'Schedule J, wiersz 13',
    'f1120.preparer.form-2220': 'Formularz 2220 (Schedule J, wiersz 14)',
    'f1120.preparer.form-4562': 'Formularz 4562',
    'f1120.preparer.distribution-never-declared': 'Liczone jako dywidenda, bez uchwały',
    'f1120.preparer.schedule-m2-line-1': 'Przeniesione z zeszłorocznego zeznania',
    'f1120.preparer.charitable-limit': 'Limit darowizn na cele charytatywne',
    'f1120.preparer.form-1125-a': 'Formularz 1125-A',
    'f1120.preparer.form-1125-e': 'Formularz 1125-E',
    'f1120.preparer.loans-due-within-a-year': 'Pożyczki płatne w ciągu roku (Schedule L, wiersze 17 i 20)',
    'f1120.preparer.meals-exceptions': 'Wyjątki dotyczące posiłków',
    'f1120.preparer.short-tax-year': 'Krótki rok podatkowy',
    'f1120.preparer.stock-distributions': 'Wypłaty w akcjach',
    'f1120.refused.typeOn': 'Formularz 1120 jest dla amerykańskiej spółki typu C (C corporation) w ostatnim dniu roku podatkowego. W dniu {date} formą prawną tej firmy było: {type}.',
    'f1120.refused.typeLastDay': 'Formularz 1120 jest dla amerykańskiej spółki typu C (C corporation) w ostatnim dniu roku podatkowego. W tym dniu formą prawną tej firmy było: {type}.',
    'f1120.refused.noType': 'nieustawione',
    'f1120.refused.itsReturn': 'Jej zeznanie to',
    'f1120.refused.ifWrong': 'Jeśli ta forma jest błędna, właściciel zmienia ją w Ustawieniach.',
    'f1120.refused.later': 'IRS nie opublikował jeszcze formularza 1120 za {year}; Pacioli doda go, gdy to nastąpi. Wybierz {years}.',
    'f1120.refused.earlier': 'Pacioli ma formularz 1120 tylko za {years}: wiersze i zasady pochodzą z formularza i instrukcji IRS za ten rok. Wybierz {years}.',
    'f1120.refused.noFiscalYear': 'Żaden rok obrotowy tej firmy nie zaczyna się w {year}, więc nie ma dla niego formularza 1120: zeznanie obejmuje rok kalendarzowy albo rok obrotowy zaczynający się w tym roku.',
    'f1120.line.1a': 'Przychody brutto lub sprzedaż',
    'f1120.line.1b': 'Zwroty i rabaty',
    'f1120.line.1c': 'Saldo: wiersz 1a minus wiersz 1b',
    'f1120.line.2': 'Koszt sprzedanych towarów (załącz formularz 1125-A)',
    'f1120.line.3': 'Zysk brutto: wiersz 1c minus wiersz 2',
    'f1120.line.4': 'Dywidendy i kwoty wliczane (Schedule C, wiersz 23)',
    'f1120.line.5': 'Odsetki',
    'f1120.line.6': 'Czynsze brutto',
    'f1120.line.7': 'Należności licencyjne brutto',
    'f1120.line.8': 'Dochód netto z zysków kapitałowych (załącz Schedule D (formularz 1120))',
    'f1120.line.9': 'Zysk (strata) netto z formularza 4797, część II, wiersz 17 (załącz formularz 4797)',
    'f1120.line.10': 'Inne przychody (zob. instrukcję, załącz zestawienie)',
    'f1120.line.11': 'Przychody razem: suma wierszy 3–10',
    'f1120.line.12': 'Wynagrodzenia członków zarządu (zob. instrukcję, załącz formularz 1125-E)',
    'f1120.line.13': 'Płace i wynagrodzenia (pomniejszone o ulgi z tytułu zatrudnienia)',
    'f1120.line.14': 'Naprawy i konserwacja',
    'f1120.line.15': 'Należności nieściągalne',
    'f1120.line.16': 'Czynsze',
    'f1120.line.17': 'Podatki i licencje',
    'f1120.line.18': 'Odsetki (zob. instrukcję)',
    'f1120.line.19': 'Darowizny na cele charytatywne',
    'f1120.line.20': 'Amortyzacja z formularza 4562 niewykazana na formularzu 1125-A ani w innym miejscu zeznania (załącz formularz 4562)',
    'f1120.line.21': 'Odpisy z tytułu wyczerpywania złóż',
    'f1120.line.22': 'Reklama',
    'f1120.line.23': 'Plany emerytalne, udziału w zyskach itp.',
    'f1120.line.24': 'Programy świadczeń pracowniczych',
    'f1120.line.25': 'Odliczenie na energooszczędne budynki komercyjne (załącz formularz 7205)',
    'f1120.line.26': 'Inne odliczenia (załącz zestawienie)',
    'f1120.line.27': 'Odliczenia razem: suma wierszy 12–26',
    'f1120.line.28': 'Dochód do opodatkowania przed odliczeniem straty operacyjnej netto i odliczeniami specjalnymi: wiersz 11 minus wiersz 27',
    'f1120.line.29a': 'Odliczenie straty operacyjnej netto (zob. instrukcję)',
    'f1120.line.29b': 'Odliczenia specjalne (Schedule C, wiersz 24)',
    'f1120.line.29c': 'Suma wierszy 29a i 29b',
    'f1120.line.30': 'Dochód do opodatkowania: wiersz 28 minus wiersz 29c',
    'f1120.line.31': 'Podatek razem (Schedule J, wiersz 12)',
    'f1120.line.32': 'Pierwsza rata zobowiązania podatkowego netto według sekcji 1062',
    'f1120.line.33': 'Wpłaty, ulgi i zobowiązanie podatkowe netto według sekcji 1062 razem (Schedule J, wiersz 23)',
    'f1120.line.34': 'Kara za podatek szacunkowy',
    'f1120.line.35': 'Kwota do zapłaty',
    'f1120.line.36': 'Nadpłata',
    'f1120s.title': 'Formularz 1120-S (zeznanie podatkowe amerykańskiej spółki typu S)',
    'f1120s.formYear': 'Formularz 1120-S {year}: zeznanie podatkowe amerykańskiej spółki typu S',
    'f1120s.taxDepreciationGiven': 'Wiersz 14 korzysta z amortyzacji podatkowej z linku, tylko w tym widoku: {amount}. Amortyzacja z ksiąg jest uzgadniana na Schedule M-1.',
    'f1120s.notFinalWhy': 'Konta bez wiersza: {n}. Wiersz 22 i wiersz 18 Schedule K nie są ostateczne, dopóki każde z nich nie trafi do wiersza.',
    'f1120s.mealsTitle': 'Posiłki (wiersz 20)',
    'f1120s.kTitle': 'Schedule K: pozycje dzielone proporcjonalnie między udziałowców',
    'f1120s.tieTitle': 'Wiersz 18 Schedule K a księgi',
    'f1120s.tie': 'Dochód netto według ksiąg wynosi {books}; wiersz 18 Schedule K to {line18}.',
    'f1120s.diff.outside': '{account}: {amount}, nigdy w wierszu 18.',
    'f1120s.diff.nondeductible': 'Wydatki niepodlegające odliczeniu: {amount} (wiersz 16c Schedule K), w księgach, ale nie w wierszu 18.',
    'f1120s.diff.taxExempt': 'Dochód zwolniony z podatku: {amount} (wiersz 16a Schedule K), w księgach, ale nie w wierszu 18.',
    'f1120s.diff.depreciationMore': 'Amortyzacja podatkowa: o {amount} wyższa niż w księgach, więc wiersz 18 jest o tyle niższy.',
    'f1120s.diff.depreciationLess': 'Amortyzacja podatkowa: o {amount} niższa niż w księgach, więc wiersz 18 jest o tyle wyższy.',
    'f1120s.tieNotFinal': 'Wiersz 18 pomija konta bez wiersza, więc nie jest ostateczny: będzie, gdy każde trafi do wiersza.',
    'f1120s.tieMiss.more': 'Wiersz 18 Schedule K jest o {amount} wyższy niż dochód netto według ksiąg z wymienionymi różnicami i tego jeszcze nie wyjaśniono.',
    'f1120s.tieMiss.less': 'Wiersz 18 Schedule K jest o {amount} niższy niż dochód netto według ksiąg z wymienionymi różnicami i tego jeszcze nie wyjaśniono.',
    'f1120s.outsideTitle': 'Nigdy na formularzu 1120-S',
    'f1120s.schedules.small': 'Przychody razem i aktywa razem są poniżej {limit}: pytanie {question} w Schedule B to Tak, a Schedule L i M-1 nie są wymagane (pokazane mimo to). Schedule M-2 jest wymagany.',
    'f1120s.m1Ties': 'Wiersz 8 równa się wierszowi 18 Schedule K.',
    'f1120s.m1Miss.more': 'Wiersz 8 jest o {amount} wyższy niż wiersz 18 Schedule K.',
    'f1120s.m1Miss.less': 'Wiersz 8 jest o {amount} niższy niż wiersz 18 Schedule K.',
    'f1120s.m1Unmapped': 'Konta bez wiersza są w dochodzie według ksiąg, ale nie w wierszu 18 Schedule K: wybierz dla nich wiersze.',
    'f1120s.m2Title': 'Schedule M-2: rachunek skumulowanych korekt i inne rachunki',
    'f1120s.m2ColA': 'Kolumna (a), AAA',
    'f1120s.m2OtherColumns': 'Kolumny (b)–(d): dochód wcześniej opodatkowany, skumulowane zyski, inne korekty.',
    'f1120s.opening.stated': 'Wiersz 1 według właściciela: {amount}.',
    'f1120s.opening.rolled': 'Wiersz 1 to wiersz 8 z zeszłego roku: {amount}.',
    'f1120s.opening.firstSYear': 'Wiersz 1 to 0: pierwszy rok jako spółka typu S.',
    'f1120s.opening.unknown': 'Wiersz 1 nie jest znany: właściciel podaje AAA na początek roku w Ustawieniach, na karcie spółki typu S.',
    'f1120s.opening.open': 'Podaj AAA na początek roku',
    'f1120s.distTitle': 'Wypłaty w roku',
    'f1120s.dist': '{date}: {amount}, {kind}, dla: {party} ({reference})',
    'f1120s.distNoParty': '{date}: {amount}, {kind}, bez wskazania udziałowca ({reference})',
    'f1120s.distKind.cash': 'gotówka',
    'f1120s.distKind.property': 'mienie',
    'f1120s.distKind.stock': 'udziały',
    'f1120s.k1Title': 'Schedule K-1: udział każdego udziałowca',
    'f1120s.k1None': 'Brak jeszcze K-1: udziałowcy nie są zapisani na każdy dzień roku.',
    'f1120s.k1Share': 'Udział w roku: {percent}% ({days} udziało-dni: posiadane udziały × dni).',
    'f1120s.k1Box': 'Pole {box}',
    'f1120s.k1Distributions': 'Pole 16 kod D (wypłaty): {amount}',
    'f1120s.checksTitle': 'Kontrole wypłat dla doradcy podatkowego',
    'f1120s.checks.statePayroll': 'Podaj ich kod na liście płac',
    'f1120s.refused.typeOn': 'Formularz 1120-S jest dla amerykańskiej spółki typu S przez cały rok podatkowy. W dniu {date} formą prawną tej firmy było: {type}.',
    'f1120s.refused.notUs': 'Formularz 1120-S jest dla amerykańskiej spółki typu S; ta firma nie jest firmą amerykańską.',
    'f1120s.refused.ended': 'Status spółki typu S ustał w trakcie tego roku podatkowego. Rok, w którym status S ustaje, to dwa krótkie lata podatkowe; tym zajmuje się doradca.',
    'f1120s.refused.fromInside': 'Spółką typu S jest od {date}, w trakcie tego roku podatkowego. Wybór statusu S obowiązuje od początku roku podatkowego, więc tę datę sprawdza doradca.',
    'f1120s.refused.fromLater': 'Spółką typu S jest od {date}: wybierz {year} lub później.',
    'f1120s.refused.later': 'IRS nie opublikował jeszcze formularza 1120-S za {year}; Pacioli doda go, gdy to nastąpi. Wybierz {years}.',
    'f1120s.refused.earlier': 'Pacioli ma formularz 1120-S tylko za {years}: wiersze i zasady pochodzą z formularza i instrukcji IRS za ten rok. Wybierz {years}.',
    'f1120s.refused.noFiscalYear': 'Żaden rok obrotowy tej firmy nie zaczyna się w {year}, więc nie ma dla niego formularza 1120-S: zeznanie obejmuje rok kalendarzowy albo rok obrotowy zaczynający się w tym roku.',
    'f1065.title': 'Formularz 1065 (zeznanie dochodu amerykańskiej spółki osobowej)',
    'f1065.formYear': 'Formularz 1065 {year}: zeznanie dochodu amerykańskiej spółki osobowej',
    'f1065.notFinalWhy': 'Konta bez wiersza: {n}. Wiersz 23 i K-1 wspólników nie są ostateczne, dopóki każde z nich nie trafi do wiersza.',
    'f1065.checksTitle': 'Kontrole tych danych',
    'f1065.check.box1Total': 'Pole 1 nie sumuje się do wiersza 23',
    'f1065.check.itemLTotal': 'Pozycja L nie zgadza się z kapitałem w księgach',
    'f1065.check.m1Tie': 'Schedule M-1 się nie zgadza',
    'f1065.check.capitalStock': 'Kapitał akcyjny lub dywidendy w spółce osobowej',
    'f1065.check.capitalNotNamed': 'Wiersze kapitału bez wskazanego wspólnika',
    'f1065.check.drawingsNotNamed': 'Wiersze wypłat bez wskazanego wspólnika',
    'f1065.check.gpNotNamed': 'Płatności gwarantowane bez wskazanego wspólnika',
    'f1065.check.notAPartner': '{partner} nie jest zapisanym wspólnikiem',
    'f1065.check.agentDrafts': 'Twój agent może przygotować korektę do Twojego zatwierdzenia.',
    'f1065.mealsTitle': 'Posiłki (wiersz {line})',
    'f1065.kTitle': 'Schedule K: pozycje przypadające wspólnikom',
    'f1065.analysisTitle': 'Analiza dochodu (straty) netto',
    'f1065.analysis.line1': 'Wiersz 1, dochód (strata) netto: {amount}',
    'f1065.analysis.generalPartners': 'Wiersz 2, wspólnicy z pełną odpowiedzialnością: {amount}',
    'f1065.analysis.limitedPartners': 'Wiersz 2, wspólnicy z ograniczoną odpowiedzialnością: {amount}',
    'f1065.analysis.llcMembers': 'Wiersz 2, członkowie LLC: {amount}',
    'f1065.tieTitle': 'Wiersz 1 analizy dochodu netto a księgi',
    'f1065.tie': 'Dochód netto według ksiąg wynosi {books}; wiersz 1 analizy dochodu netto to {line1}.',
    'f1065.diff.guaranteedPayments': 'Płatności gwarantowane: {amount}, koszt w księgach i pozycja wspólnika w wierszu 1.',
    'f1065.diff.outside': '{account}: {amount}, nigdy w wierszu 1.',
    'f1065.diff.nondeductible': 'Wydatki niepodlegające odliczeniu: {amount}, w księgach, ale nie w wierszu 1.',
    'f1065.diff.taxExempt': 'Dochód zwolniony z podatku: {amount}, w księgach, ale nie w wierszu 1.',
    'f1065.diff.unmapped': '{account}: {amount}, jeszcze bez wiersza.',
    'f1065.tieNotFinal': 'Wiersz 1 pomija konta bez wiersza, więc nie jest ostateczny: będzie, gdy każde trafi do wiersza.',
    'f1065.tieMiss.more': 'Wiersz 1 jest o {amount} wyższy niż dochód netto według ksiąg z wymienionymi różnicami i tego jeszcze nie wyjaśniono.',
    'f1065.tieMiss.less': 'Wiersz 1 jest o {amount} niższy niż dochód netto według ksiąg z wymienionymi różnicami i tego jeszcze nie wyjaśniono.',
    'f1065.outsideTitle': 'Nigdy na formularzu 1065',
    'f1065.q4Title': 'Schedule B, pytanie 4: mała spółka osobowa',
    'f1065.q4.a': '(a) Przychody razem {amount}, poniżej {limit}: spełnione.',
    'f1065.q4.aNot': '(a) Przychody razem {amount}, nie poniżej {limit}: niespełnione.',
    'f1065.q4.b': '(b) Aktywa razem {amount}, poniżej {limit}: spełnione.',
    'f1065.q4.bNot': '(b) Aktywa razem {amount}, nie poniżej {limit}: niespełnione.',
    'f1065.m3.required': 'Schedule M-3: wymagany.',
    'f1065.m3.notRequired': 'Schedule M-3: niewymagany.',
    'f1065.m1Ties': 'Wiersz 9 równa się wierszowi 1 analizy dochodu netto.',
    'f1065.m1Miss.more': 'Wiersz 9 jest o {amount} wyższy niż wiersz 1 analizy dochodu netto.',
    'f1065.m1Miss.less': 'Wiersz 9 jest o {amount} niższy niż wiersz 1 analizy dochodu netto.',
    'f1065.m2Title': 'Schedule M-2: rachunki kapitałowe wspólników',
    'f1065.m2ItemsTitle': 'Z czego składają się wiersze',
    'f1065.m2Item': '{date}: wiersz {line}, {amount}, {party} ({reference})',
    'f1065.m2ItemNoParty': '{date}: wiersz {line}, {amount} ({reference})',
    'f1065.m2ItemNoReference': '{date}: wiersz {line}, {amount}',
    'f1065.m2ItemPartyNoReference': '{date}: wiersz {line}, {amount}, {party}',
    'f1065.m2Ties': 'Wiersz 9 równa się wierszowi 21 Schedule L (kapitał wspólników).',
    'f1065.m2Miss.more': 'Wiersz 9 jest o {amount} wyższy niż wiersz 21 Schedule L.',
    'f1065.m2Miss.less': 'Wiersz 9 jest o {amount} niższy niż wiersz 21 Schedule L.',
    'f1065.k1Title': 'Schedule K-1, dla każdego wspólnika',
    'f1065.k1.notRecorded': 'Niezapisany wspólnik',
    'f1065.k1.itemJ': 'Pozycja J: udziały w zysku, stratach i kapitale',
    'f1065.k1.capital': 'Kapitał',
    'f1065.k1.selfEmployment': 'Pole 14, kod A (dochód z samozatrudnienia): {amount}',
    'f1065.k1.selfEmploymentListed': 'Pole 14, kod A (dochód z samozatrudnienia): dla doradcy',
    'f1065.k1.itemL': 'Pozycja L: rachunek kapitałowy wspólnika (dane z ksiąg)',
    'f1065.itemL.beginning': 'Kapitał na początek roku',
    'f1065.itemL.contributed': 'Kapitał wniesiony w roku',
    'f1065.itemL.currentYear': 'Dochód (strata) netto za bieżący rok',
    'f1065.itemL.otherChange': 'Inne zwiększenia (zmniejszenia)',
    'f1065.itemL.withdrawals': 'Wypłaty i podziały',
    'f1065.itemL.ending': 'Kapitał na koniec roku',
    'f1065.itemL.perBooks': 'Według ksiąg',
    'f1065.preparer.tax-basis-capital': 'Kapitał według zasad podatkowych',
    'f1065.preparer.special-allocations': 'Alokacje szczególne',
    'f1065.preparer.liabilities-and-built-in-gain': 'Zobowiązania i zysk wbudowany',
    'f1065.preparer.other-schedules': 'Inne załączniki',
    'f1065.preparer.due-date': 'Termin złożenia',
    'f1065.preparer.self-employment': 'Dochód z samozatrudnienia',
    'f1065.preparer.health-insurance': 'Ubezpieczenie zdrowotne wspólników',
    'f1065.preparer.varying-interests': 'Udziały zmienione w ciągu roku',
    'f1065.preparer.property-distribution': 'Wypłaty w postaci mienia',
    'f1065.preparer.property-contribution': 'Mienie wniesione',
    'f1065.preparer.drawings-still-owed': 'Należne wspólnikom na koniec roku',
    'f1065.preparer.earlier-years-not-closed': 'Wcześniejsze lata niezamknięte',
    'f1065.preparer.form-1125-a': 'Formularz 1125-A (koszt sprzedanych towarów)',
    'f1065.preparer.form-4562': 'Formularz 4562 (amortyzacja)',
    'f1065.preparer.meals-exceptions': 'Wyjątki dotyczące posiłków',
    'f1065.preparer.short-tax-year': 'Krótki rok podatkowy',
    'f1065.refused.typeOn': 'Formularz 1065 jest dla amerykańskiej spółki osobowej w każdym dniu roku podatkowego. W dniu {date} forma organizacyjna tej firmy to: {type}.',
    'f1065.refused.notUs': 'Formularz 1065 jest dla amerykańskiej spółki osobowej; ta firma nie jest firmą amerykańską.',
    'f1065.refused.later': 'IRS nie opublikował jeszcze formularza 1065 za {year}; Pacioli doda go, gdy to nastąpi. Wybierz {years}.',
    'f1065.refused.earlier': 'Pacioli ma formularz 1065 tylko za {years}: wiersze i zasady pochodzą z formularza i instrukcji IRS z tego roku. Wybierz {years}.',
    'f1065.refused.noFiscalYear': 'Żaden rok obrotowy tej firmy nie zaczyna się w {year}, więc nie ma dla niego formularza 1065: zeznanie obejmuje rok kalendarzowy albo rok obrotowy zaczynający się w tym roku.',
    // task u126 (Product/UX u126 B-S3-3): the year's split, on Form 1065.
    'f1065.alloc.interim': 'Jak dzielony jest rok {year}: przy każdej zmianie udziałów (śródroczne zamknięcie ksiąg).',
    'f1065.alloc.proration': 'Jak dzielony jest rok {year}: według dni, zgodnie z pisemnym wyborem wspólników z {date}.',
    'f1065.alloc.change': 'Zmień to w Ustawieniach',
    'f1120s.preparer.lines-23a-28': 'Podatek i wpłaty (wiersze 23a–28)',
    'f1120s.preparer.m2-columns-b-d': 'Schedule M-2, kolumny (b)–(d)',
    'f1120s.preparer.meals-exceptions': 'Wyjątki dotyczące posiłków',
    'f1120s.preparer.property-distributions': 'Wypłaty w postaci mienia',
    'f1120s.preparer.distributions-not-named': 'Wypłaty bez wskazania udziałowca',
    'f1120s.preparer.distributions-declared-not-paid': 'Zadeklarowane, niewypłacone do końca roku',
    'f1120s.preparer.distributions-declared-before': 'Zadeklarowane przed rokiem, wypłacone w nim',
    'f1120s.preparer.distribution-counted-earlier': 'Zadeklarowane w roku, wypłacone we wcześniejszym roku',
    'f1120s.preparer.distributions-paid-over-declared': 'Wypłacono więcej niż zadeklarowano',
    'f1120s.preparer.distributions-paid-over-declared-unnamed': 'Wypłacono więcej niż zadeklarowano, bez wskazania osoby',
    'f1120s.preparer.opening-owed-to-shareholders': 'Należne udziałowcom na początek roku',
    'f1120s.preparer.net-negative-adjustment': 'Ujemna korekta netto',
    'f1120s.preparer.shareholder-loans': 'Pożyczki dla udziałowców',
    'f1120s.preparer.shareholder-payable-debit': 'Saldo debetowe udziałowca na zobowiązaniu: zaliczka czy pożyczka?',
    'f1120s.preparer.shareholder-tax-paid': 'Podatek zapłacony za udziałowca',
    'f1120s.preparer.stock-movements': 'Udziały wyemitowane lub odkupione',
    'f1120s.preparer.section-1377a2-election': 'Wybór na podstawie sekcji 1377(a)(2)',
    'f1120s.preparer.short-tax-year': 'Krótki rok podatkowy',
    'f1120s.preparer.capital-gains': 'Zyski kapitałowe (Schedule D)',
    'f1120s.preparer.rental-real-estate': 'Nieruchomości na wynajem (formularz 8825)',
    'f1120s.preparer.form-4562': 'Amortyzacja (formularz 4562)',
    'f1120s.preparer.form-1125-a': 'Koszt sprzedanych towarów (formularz 1125-A)',
    'f1120s.preparer.form-1125-e': 'Wynagrodzenia członków zarządu (formularz 1125-E)',
    'f1120s.preparer.distribution-returned': 'Zwrócona wypłata',
    'f1120s.preparer.c-year-dividend-returned': 'Zwrócona dywidenda z roku C',
    'f1120s.line.1a': 'Przychody brutto lub sprzedaż',
    'f1120s.line.1b': 'Zwroty i rabaty',
    'f1120s.line.1c': 'Saldo: wiersz 1a minus wiersz 1b',
    'f1120s.line.2': 'Koszt sprzedanych towarów (załącz formularz 1125-A)',
    'f1120s.line.3': 'Zysk brutto: wiersz 1c minus wiersz 2',
    'f1120s.line.4': 'Zysk (strata) netto z formularza 4797, część II, wiersz 17 (załącz formularz 4797)',
    'f1120s.line.5': 'Inne przychody (straty) (zob. instrukcję, załącz zestawienie)',
    'f1120s.line.6': 'Przychody (straty) razem: suma wierszy 3–5',
    'f1120s.line.7': 'Wynagrodzenia członków zarządu (zob. instrukcję, załącz formularz 1125-E)',
    'f1120s.line.8': 'Płace i wynagrodzenia (pomniejszone o ulgi z tytułu zatrudnienia)',
    'f1120s.line.9': 'Naprawy i konserwacja',
    'f1120s.line.10': 'Należności nieściągalne',
    'f1120s.line.11': 'Czynsze',
    'f1120s.line.12': 'Podatki i licencje',
    'f1120s.line.13': 'Odsetki (zob. instrukcję)',
    'f1120s.line.14': 'Amortyzacja z formularza 4562 niewykazana na formularzu 1125-A ani w innym miejscu zeznania (załącz formularz 4562)',
    'f1120s.line.15': 'Odpisy z tytułu wyczerpywania złóż (bez ropy i gazu)',
    'f1120s.line.16': 'Reklama',
    'f1120s.line.17': 'Plany emerytalne, udziału w zyskach itp.',
    'f1120s.line.18': 'Programy świadczeń pracowniczych',
    'f1120s.line.19': 'Odliczenie na energooszczędne budynki komercyjne (załącz formularz 7205)',
    'f1120s.line.20': 'Inne odliczenia (załącz zestawienie)',
    'f1120s.line.21': 'Odliczenia razem: suma wierszy 7–20',
    'f1120s.line.22': 'Zwykły dochód (strata) z działalności: wiersz 6 minus wiersz 21',
    'f1120s.line.23a': 'Podatek od nadwyżki pasywnego dochodu netto lub od odzyskania LIFO (zob. instrukcję)',
    'f1120s.line.23b': 'Podatek z Schedule D (formularz 1120-S)',
    'f1120s.line.23c': 'Suma wierszy 23a i 23b (zob. instrukcję co do innych podatków)',
    'f1120s.line.24a': 'Wpłaty podatku szacunkowego za bieżący rok i nadpłata z poprzedniego roku zaliczona na bieżący',
    'f1120s.line.24b': 'Podatek wpłacony z formularzem 7004',
    'f1120s.line.24c': 'Ulga z tytułu federalnego podatku od paliw (załącz formularz 4136)',
    'f1120s.line.24d': 'Kwota płatności z wyboru z formularza 3800',
    'f1120s.line.24z': 'Suma wierszy 24a–24d',
    'f1120s.line.25': 'Kara za podatek szacunkowy',
    'f1120s.line.26': 'Kwota do zapłaty',
    'f1120s.line.27': 'Nadpłata',
    'f1120s.line.28': 'Kwota z wiersza 27: zaliczona na podatek szacunkowy na następny rok lub zwrócona',
    'scheduleC.year': 'Rok podatkowy',
    'scheduleC.print': 'Drukuj',
    'scheduleC.received1099Help': 'Formularze 1099‑NEC i 1099‑K otrzymane za rok, tak jak na formularzach. Zapisywane za rok, porównywane z wierszem 1, nigdy nie księgowane.',
    'scheduleC.badAmount': 'Wpisz kwotę jak na formularzu, powyżej 0, np. 5000.00.',
    'scheduleC.refused.notSoleProprietor': 'Schedule C jest dla amerykańskiej jednoosobowej działalności lub jednoosobowej LLC. Ta firma ma inny typ organizacji; właściciel może go zmienić w Ustawieniach.',
    'scheduleC.refused.year': 'Pacioli ma Schedule C tylko za 2026: wiersze i zasady pochodzą z formularza i instrukcji IRS za ten rok. Wybierz 2026.',
    'scheduleC.formYear': 'Schedule C (formularz 1040) {year}: zysk lub strata z działalności',
    'scheduleC.period': '{from} – {to}, w {currency}',
    'scheduleC.part.I': 'Część I: przychody',
    'scheduleC.part.II': 'Część II: wydatki',
    'scheduleC.part.III': 'Część III: koszt sprzedanych towarów',
    'scheduleC.col.line': 'Wiersz',
    'scheduleC.col.label': 'Jak na formularzu',
    'scheduleC.col.amount': 'Kwota',
    'scheduleC.listed': 'Dla doradcy',
    'scheduleC.mealsLine': '{total} za posiłki, {percent}%: {deductible}',
    'scheduleC.note.13': 'Amortyzacja z ksiąg: wartość księgowa. Amortyzacja podatkowa i jej wybory należą do doradcy.',
    'scheduleC.note.30': 'Nie liczona: firmowe użycie domu ustala doradca (formularz 8829 lub metoda uproszczona).',
    'scheduleC.note.31': 'Wiersz 29 minus wiersz 30; wiersz 30 nie jest tu ujęty.',
    'scheduleC.note.35': 'Konta zapasów na początek roku.',
    'scheduleC.note.36-39': 'Wyliczone: wiersz 42 plus wiersz 41 minus wiersz 35. Księgi nie dzielą zakupów, robocizny, materiałów i innych kosztów.',
    'scheduleC.note.41': 'Konta zapasów na koniec roku.',
    'scheduleC.note.42': 'Konta kosztu sprzedanych towarów z wiersza 4.',
    'scheduleC.by.company': 'ustawione dla tej firmy',
    'scheduleC.by.group': 'jak jego grupa {group}',
    'scheduleC.by.type': 'według typu konta',
    'scheduleC.by.standard': 'konto standardowego planu kont',
    'scheduleC.by.name': 'według nazwy',
    'scheduleC.tieTitle': 'Wiersz 31 a rachunek zysków i strat',
    'scheduleC.tie': 'Zysk netto roku w rachunku zysków i strat wynosi {pl}; wiersz 31 to {line31}.',
    'scheduleC.diff.meals': '{amount}: {percent}% posiłków, których nie można odliczyć',
    'scheduleC.diff.outside': '{amount}: {account}, nigdy w Schedule C',
    'scheduleC.diff.unmapped': '{amount}: {account}, w żadnym wierszu',
    'scheduleC.diff.any': '{amount}: {account}',
    'scheduleC.ties': 'Każda różnica jest wyjaśniona.',
    'scheduleC.unplaced': 'Konta jeszcze bez wiersza: {n}. Wiersz 31 ich nie obejmuje, więc nie jest ostateczny, dopóki każde nie zostanie przypisane.',
    'scheduleC.unplacedLower': 'Konta jeszcze bez wiersza: {n}. Bez nich wiersz 31 jest niższy o {amount}, więc nie jest ostateczny, dopóki każde nie zostanie przypisane.',
    'scheduleC.unplacedHigher': 'Konta jeszcze bez wiersza: {n}. Bez nich wiersz 31 jest wyższy o {amount}, więc nie jest ostateczny, dopóki każde nie zostanie przypisane.',
    'scheduleC.notFinal': 'Nieostateczny: konta jeszcze bez wiersza: {n} (lista niżej)',
    'scheduleC.above': 'Wiersz 31 jest o {amount} wyższy niż zysk netto w rachunku zysków i strat.',
    'scheduleC.below': 'Wiersz 31 jest o {amount} niższy niż zysk netto w rachunku zysków i strat.',
    'scheduleC.overLine1': 'Formularze dają o {amount} więcej niż wiersz 1. Sprawdź, czy każda zgłoszona płatność jest w księgach. 1099‑K liczy brutto, więc zwroty, opłaty i podatek od sprzedaży mogą wyjaśnić część różnicy. Pacioli nie zmienia wiersza 1.',
    'scheduleC.mealsBefore': 'posiłki przed podziałem na pół: {amount}',
    'scheduleC.notTie': '{amount} nie jest wyjaśnione. Powiedz o tym księgowemu.',
    'scheduleC.unmappedTitle': 'Konta w żadnym wierszu',
    'scheduleC.unmappedWhy': 'Pacioli ich nie zgaduje. Poproś agenta, by przypisał każde do wiersza (na przykład: Coworking Desk do wiersza 20b), albo zostaw to doradcy.',
    'scheduleC.outsideTitle': 'Nigdy w Schedule C',
    'scheduleC.preparerTitle': 'Dla doradcy',
    'scheduleC.preparer.home-office': 'Biuro w domu (wiersz 30)',
    'scheduleC.preparer.vehicle': 'Metoda dla pojazdu (wiersz 9)',
    'scheduleC.preparer.depreciation': 'Amortyzacja (wiersz 13)',
    'scheduleC.preparer.self-employment-tax': 'Podatek od samozatrudnienia (Schedule SE)',
    'scheduleC.preparer.meals-80-percent': 'Posiłki w 80% lub 100%',
    'scheduleC.onLine': 'wiersz {line}: {amount}',
    'scheduleC.drawsTitle': 'Wypłaty właściciela',
    'scheduleC.drawsWhy': 'To, co wypłacił właściciel, to kapitał, nigdy wydatek w Schedule C.',
    'scheduleC.received1099Title': 'Otrzymane formularze 1099',
    // issue 172 (task us2): Schedule C's header answers.
    'scheduleC.hdr.title': 'Pytania w Schedule C za {year}',
    'scheduleC.hdr.f': 'F. Metoda rachunkowości',
    'scheduleC.hdr.cash': 'Kasowa (cash)',
    'scheduleC.hdr.accrual': 'Memoriałowa (accrual)',
    'scheduleC.hdr.methodOther': 'Inna',
    'scheduleC.hdr.otherIs': 'Inna: {words}',
    'scheduleC.hdr.otherLabel': 'Jaka metoda?',
    'scheduleC.hdr.otherNeeded': 'Podaj metodę, do 60 znaków, na przykład „hybrid”.',
    'scheduleC.hdr.inv': 'Zapasy (sekcja 471(c))',
    'scheduleC.hdr.invInventory': 'Prowadzone jako zapasy (część III)',
    'scheduleC.hdr.invSupplies': 'Traktowane jako materiały i zaopatrzenie',
    'scheduleC.hdr.invBooks': 'Według własnego ujęcia w księgach',
    'scheduleC.hdr.i': 'I. Płatności wymagające formularzy 1099',
    'scheduleC.hdr.iYes': 'Tak. Dostawcy oznaczeni jako wymagający 1099, którym zapłacono kwotę wymagającą formularza: {n}.',
    'scheduleC.hdr.iNo': 'Nie: żaden dostawca oznaczony jako wymagający 1099 nie otrzymał kwoty wymagającej formularza.',
    'scheduleC.hdr.iNoneMarked': 'Żaden dostawca nie jest oznaczony jako wymagający 1099, więc księgi żadnego nie pokazują. Jeśli firma płaciła wykonawcom, oznacz ich na stronie Formularze 1099 albo poproś o to agenta.',
    'scheduleC.hdr.iUnknown': 'Nieznane: nie można odczytać sum 1099 za {year}.',
    // task n99 (issue 172 follow-ups): the Forms 1099 page.
    'nav.form1099': 'Formularze 1099',
    'nav.about.form1099': 'Ile zapłacono w roku każdemu dostawcy oznaczonemu jako wymagający 1099, wobec progu IRS.',
    'form1099.title': 'Formularze 1099',
    'form1099.intro': 'Ile firma zapłaciła każdemu dostawcy oznaczonemu jako wymagający 1099, według daty płatności.',
    'form1099.year': 'Płatności dokonane w roku',
    'form1099.preview': 'Podgląd: przed złożeniem sprawdź każdą sumę i próg z instrukcjami IRS. Pacioli nie składa formularzy w IRS ani ich nie drukuje. Płatności kartą też się tu liczą: operatorzy kart zgłaszają je na formularzu 1099‑K, więc przed złożeniem odejmij je od sumy dostawcy.',
    'form1099.print': 'Drukuj',
    'form1099.need': 'Wymagają 1099 za {year}',
    'form1099.needNone': 'W {year} żaden dostawca oznaczony jako wymagający 1099 nie otrzymał kwoty wymagającej formularza.',
    'form1099.below': 'Poniżej progu',
    'form1099.col.party': 'Dostawca',
    'form1099.col.formBox': 'Formularz i pole',
    'form1099.col.tin': 'TIN',
    'form1099.col.payments': 'Płatności',
    'form1099.col.refunds': 'Zwroty',
    'form1099.col.total': 'Zapłacono w {year}',
    'form1099.col.actions': 'Działania',
    'form1099.formBox': '1099‑{form} pole {box}, {label}',
    'form1099.tinEnding': 'Kończy się na {last4}',
    'form1099.tinMissing': 'Brak TIN: formularz go wymaga.',
    'form1099.negative': 'Zwroty w {year} przekroczyły to, co zapłacono.',
    'form1099.thresholds': 'Zastosowane progi',
    'form1099.thresholdLine': '{formBox}: {amount} lub więcej',
    'form1099.source': 'Według instrukcji IRS do formularzy 1099‑MISC i 1099‑NEC, wydanie 12/2026.',
    'form1099.unmarked': 'Opłaceni w {year}, nieoznaczeni',
    'form1099.unmarkedHelp': 'Ci dostawcy otrzymali płatności w {year}, ale nie są oznaczeni jako wymagający 1099. Wykonawca, wynajmujący lub prawnik często go wymaga; większość dostawców będących korporacjami nie.',
    'form1099.empty': 'Żaden dostawca nie jest oznaczony jako wymagający 1099 i żaden nie otrzymał płatności w {year}.',
    'form1099.noTable': 'Pacioli ma progi IRS tylko na 2026, więc nie wskaże, kto wymaga 1099 za {year}. Twój agent może odczytać sumy za {year} z progami, które mu podasz.',
    'form1099.notUs': 'Formularze 1099 są dla firm z USA; ta firma nie jest w Stanach Zjednoczonych.',
    'form1099.notUsd': 'Waluta firmy to {currency}: progi IRS są w dolarach USA, a te sumy w {currency}.',
    'form1099.printLine': 'Formularze 1099 za {year}, {company}. Podgląd, nie złożono.',
    'form1099.paid': 'Zapłacono {amount}',
    'form1099.mark': 'Oznacz',
    'form1099.change': 'Zmień',
    'form1099.markOther': 'Oznacz dostawcę',
    'form1099.changeFor': 'Zmień: {party}',
    'form1099.markFor': 'Oznacz: {party}',
    'form1099.ownerOnly': 'Tylko właściciel oznacza dostawców jako wymagających 1099.',
    'form1099.reason': 'Oznaczono na stronie Formularze 1099: {party}',
    'form1099.f.title': 'Oznacz: {party}',
    'form1099.f.party': 'Dostawca',
    'form1099.f.needs': 'Wymaga 1099',
    'form1099.f.yes': 'Tak',
    'form1099.f.no': 'Nie',
    'form1099.f.form': 'Formularz',
    'form1099.f.box': 'Pole',
    'form1099.f.boxOption': '{box}, {label}',
    'form1099.f.tin': 'TIN (SSN, EIN lub ITIN)',
    'form1099.f.tinShow': 'Pokaż',
    'form1099.f.tinHide': 'Ukryj',
    'form1099.f.tinShowLabel': 'Pokaż TIN',
    'form1099.f.tinHideLabel': 'Ukryj TIN',
    'form1099.f.tinOnFile': 'Zapisany: kończy się na {last4}.',
    'form1099.f.tinNone': 'Brak zapisanego.',
    'form1099.f.tinKeep': 'Zostaw puste, by zachować zapisany.',
    'form1099.f.tinRemove': 'Usuń zapisany TIN',
    'form1099.f.save': 'Zapisz',
    'form1099.f.cancel': 'Anuluj',
    'form1099.f.nothing': 'Nic się nie zmieniło.',
    'form1099.saved.marked': 'Zapisano: {party} oznaczono dla {formBox}.',
    'form1099.saved.unmarked': 'Zapisano: {party} nie wymaga już 1099. Formularz, pole i TIN zostają.',
    'form1099.r.party': 'Wpisz nazwę dostawcy.',
    'form1099.r.notSupplier': '{party} nie jest dostawcą. Jako wymagającego 1099 oznacza się tylko dostawcę.',
    'form1099.r.noParty': 'Nie ma dostawcy o nazwie {party}. Wybierz z listy.',
    'form1099.r.tin': 'TIN ma 9 cyfr: SSN, EIN lub ITIN. Myślniki i spacje są dozwolone. Wpisz go ponownie.',
    'form1099.r.form': 'Wybierz formularz.',
    'form1099.r.box': 'Wybierz pole.',
    'form1099.r.notSaved': 'Nie udało się zapisać i nic się nie zmieniło. Spróbuj ponownie; jeśli błąd się powtarza, poproś agenta o sprawdzenie dziennika serwera.',
    'scheduleC.hdr.iLink': 'Zobacz płatności 1099 za {year}',
    'scheduleC.hdr.iNoneMarkedApprover': 'Żaden dostawca nie jest oznaczony jako wymagający 1099, więc księgi żadnego nie pokazują. Jeśli firma płaciła wykonawcom, poproś właściciela o oznaczenie ich na stronie Formularze 1099 albo poproś o to agenta.',
    'scheduleC.hdr.iNoneMarkedViewer': 'Żaden dostawca nie jest oznaczony jako wymagający 1099, więc księgi żadnego nie pokazują. Jeśli firma płaciła wykonawcom, dostawców wymagających 1099 oznacza właściciel lub agent.',
    'scheduleC.hdr.j': 'J. Formularze 1099 złożone lub do złożenia',
    'scheduleC.hdr.yes': 'Tak',
    'scheduleC.hdr.no': 'Nie',
    'scheduleC.hdr.jNotAsked': 'Tylko gdy w wierszu I jest Tak.',
    'scheduleC.hdr.notSet': 'Nie podano',
    'scheduleC.hdr.notSetLine': 'Nie podano. Pacioli nie zakłada odpowiedzi.',
    'scheduleC.hdr.statedFor': 'Podane za {year}; obowiązuje w kolejnych latach, dopóki tego nie zmienisz.',
    'scheduleC.hdr.savedOn': 'Zapisano {date}.',
    'scheduleC.hdr.ownerOnly': 'Tylko właściciel je podaje.',
    'scheduleC.hdr.set': 'Podaj',
    'scheduleC.hdr.change': 'Zmień',
    'scheduleC.hdr.save': 'Zapisz',
    'scheduleC.hdr.cancel': 'Anuluj',
    'scheduleC.hdr.saved': 'Zapisano jako {id}.',
    'scheduleC.hdr.unchanged': 'Nic się nie zmieniło.',
    'scheduleC.hdr.reason': 'Odpowiedzi w Schedule C za {year}, na stronie Schedule C',
    'scheduleC.received1099Total': '1099‑NEC {nec}, 1099‑K {k}: razem {total}, wobec przychodów brutto (wiersz 1) {line1}.',
    'scheduleC.received1099Why': 'Z formularzy zapisanych za rok, jak na papierze. Zwroty i opłaty są pokazane osobno, nigdy nie odjęte; Pacioli nie zmienia wiersza 1.',
    'scheduleC.rcv.empty': 'Brak zapisanych formularzy za {year}.',
    'scheduleC.rcv.add': 'Dodaj formularz',
    'scheduleC.rcv.formCol': 'Formularz',
    'scheduleC.rcv.payerCol': 'Płatnik',
    'scheduleC.rcv.amountCol': 'Kwota',
    'scheduleC.rcv.noteCol': 'Uwaga',
    'scheduleC.rcv.actions': 'Zmień lub usuń',
    'scheduleC.rcv.payer': 'Płatnik, jak na formularzu',
    'scheduleC.rcv.amount': 'Kwota, jak na formularzu',
    'scheduleC.rcv.note': 'Uwaga (opcjonalnie)',
    'scheduleC.rcv.byAgent': 'Zapisane przez agenta',
    'scheduleC.rcv.change': 'Zmień',
    'scheduleC.rcv.remove': 'Usuń',
    'scheduleC.rcv.save': 'Zapisz',
    'scheduleC.rcv.cancel': 'Anuluj',
    'scheduleC.rcv.changeName': 'Zmień {form} od {payer}',
    'scheduleC.rcv.removeName': 'Usuń {form} od {payer}',
    'scheduleC.rcv.removeTitle': 'Usunąć {form} od {payer}?',
    'scheduleC.rcv.removeWhat': 'W księgach nic się nie zmieni. Usunięcie zostanie zapisane, a historia formularza zostaje.',
    'scheduleC.rcv.ownerOnly': 'Tylko właściciel je zmienia.',
    'scheduleC.rcv.saved': 'Zapisano jako {id}.',
    'scheduleC.rcv.unchanged': 'Nic się nie zmieniło.',
    'scheduleC.rcv.needPayer': 'Wpisz, kto wysłał formularz.',
    'scheduleC.rcv.payerLong': 'Płatnik może mieć najwyżej 200 znaków.',
    'scheduleC.rcv.noteLong': 'Uwaga może mieć najwyżej 300 znaków.',
    'scheduleC.rcv.tooMany': 'Pacioli przechowuje do 50 formularzy na rok. Usuń jeden, zanim dodasz kolejny.',
    'scheduleC.rcv.gone': 'Tego formularza już nie ma; lista została odczytana ponownie.',
    'scheduleC.rcv.reason': 'Otrzymane formularze 1099 za {year}, ze strony Schedule C',
    'scheduleC.rcv.over': 'Formularze dają o {amount} więcej niż wiersz 1. Porównanie jest w podsumowaniu poniżej.',
    'scheduleC.rcv.toStatement': 'Przejdź do wyjaśnienia do załączenia',
    'scheduleC.rcv.fig.nec': 'Formularze 1099‑NEC',
    'scheduleC.rcv.fig.k': 'Formularze 1099‑K',
    'scheduleC.rcv.fig.together': 'Razem',
    'scheduleC.rcv.fig.line1': 'Przychody brutto (wiersz 1)',
    'scheduleC.rcv.fig.difference': 'Różnica',
    'scheduleC.rcv.fig.refunds': 'Zwroty (wiersz 2), pokazane osobno',
    'scheduleC.rcv.fig.fees': 'Opłaty (wiersz 10), pokazane osobno',
    'scheduleC.rcv.kNote': 'Instrukcja do Schedule C wymaga wyjaśnienia tylko dla formularzy 1099‑NEC. Dla 1099‑K odsyła do Instructions for Payee na formularzu i IRS.gov/Gig. Sposób dopasowania 1099‑K należy do doradcy.',
    'scheduleC.rcv.statementTitle': 'Wyjaśnienie do załączenia (1099‑NEC powyżej wiersza 1)',
    'scheduleC.rcv.statementWhy': 'Instrukcja do Schedule C (2026), wiersz 1, mówi:',
    'scheduleC.rcv.statementDraft': 'Projekt z kwotami. Wyjaśnienie należy do Ciebie lub doradcy.',
    'scheduleC.rcv.copy': 'Kopiuj projekt',
    'scheduleC.rcv.copied': 'Skopiowano.',
    'scheduleC.rcv.copyFailed': 'Przeglądarka nie pozwoliła skopiować. Projekt jest zaznaczony: skopiuj go z klawiatury.',
    'scheduleC.se.title': 'Podatek od samozatrudnienia do dziś (Schedule SE)',
    'scheduleC.se.titlePast': 'Podatek od samozatrudnienia za {year} (Schedule SE)',
    'scheduleC.se.link': 'Podatek od samozatrudnienia do dziś i terminy 1040-ES',
    'scheduleC.se.linkPast': 'Podatek od samozatrudnienia za {year} i terminy 1040-ES',
    'scheduleC.se.period': 'Podgląd: do sprawdzenia przez amerykańskiego doradcę podatkowego. To nie jest zeznanie. Od zysku tej firmy, od {from} do {to}.',
    'scheduleC.se.notFinal': 'Nieostateczne: konta jeszcze bez wiersza Schedule C: {n}. Ich przypisanie może zmienić te kwoty i to, czy podatek w ogóle wystąpi.',
    'scheduleC.se.toList': 'Zobacz listę',
    'scheduleC.se.noProfit': 'Do dziś nie ma zysku, więc nie ma podatku od samozatrudnienia z tej firmy.',
    'scheduleC.se.noProfitPast': 'W {year} nie było zysku, więc nie ma podatku od samozatrudnienia z tej firmy.',
    'scheduleC.se.noProfitUnplaced': 'Bez tych kont firma nie wykazuje zysku.',
    'scheduleC.se.under': 'Dochód netto to {amount}, poniżej {floor}: do dziś nie ma podatku od samozatrudnienia z tej firmy.',
    'scheduleC.se.underPast': 'Dochód netto to {amount}, poniżej {floor}: nie ma podatku od samozatrudnienia z tej firmy.',
    'scheduleC.se.underUnplaced': 'Bez tych kont dochód netto to {amount}, poniżej {floor}.',
    'scheduleC.se.fig.line31': 'Zysk netto do dziś (Schedule C, wiersz 31)',
    'scheduleC.se.fig.line31Past': 'Zysk netto (Schedule C, wiersz 31)',
    'scheduleC.se.fig.net': 'Dochód netto ({rate} tej kwoty)',
    'scheduleC.se.fig.socialSecurity': 'Social Security ({rate}, do {limit})',
    'scheduleC.se.fig.medicare': 'Medicare ({rate})',
    'scheduleC.se.fig.tax': 'Podatek od samozatrudnienia od tego zysku',
    'scheduleC.se.fig.half': 'Połowa, do odliczenia w Twoim zeznaniu',
    'scheduleC.se.datesTitle': 'Terminy płatności Form 1040-ES za {year}',
    'scheduleC.se.col.payment': 'Wpłata',
    'scheduleC.se.col.due': 'Termin',
    'scheduleC.se.col.state': 'Stan',
    'scheduleC.se.payment.1': '1.',
    'scheduleC.se.payment.2': '2.',
    'scheduleC.se.payment.3': '3.',
    'scheduleC.se.payment.4': '4.',
    'scheduleC.se.state.passed': 'Minął',
    'scheduleC.se.state.next': 'Następny',
    'scheduleC.se.state.later': 'Później',
    'scheduleC.se.datesNote': 'Tylko terminy. To, czy trzeba płacić i ile, ustala się w zeznaniu osobistym.',
    'scheduleC.se.leavesOut': 'Czego tu nie ma: {items} i jeszcze {n}',
    'scheduleC.se.outName.wages': 'pensja z pracy',
    'scheduleC.se.outName.other-businesses': 'inne firmy',
    'scheduleC.se.outName.spouse': 'firma małżonka',
    'scheduleC.se.outName.additional-medicare': 'dodatkowy podatek Medicare',
    'scheduleC.se.outName.church': 'dochód z kościoła',
    'scheduleC.se.outName.optional-methods': 'metody opcjonalne',
    'scheduleC.se.outName.line-31': 'zmiany doradcy w wierszu 31',
    'scheduleC.se.outName.not-subject': 'dochód nieobjęty tym podatkiem',
    'scheduleC.se.out.wages': 'Pensja z pracy. Najpierw wykorzystuje część rocznego limitu Social Security, więc ta część może być niższa.',
    'scheduleC.se.out.other-businesses': 'Twoje inne firmy, gospodarstwa i spółki osobowe. Jeden Schedule SE łączy je razem, więc strata w jednej zmniejsza pozostałe, a próg 400 USD dotyczy sumy.',
    'scheduleC.se.out.spouse': 'Firma małżonka. Każde z małżonków ma własny Schedule SE, a wspólnie prowadzona firma może zostać podzielona.',
    'scheduleC.se.out.additional-medicare': 'Dodatkowy podatek Medicare 0,9%. Może wystąpić, gdy pensja i dochód z samozatrudnienia razem przekraczają 250 000 USD (małżonkowie rozliczający się wspólnie), 125 000 USD (małżonkowie osobno) lub 200 000 USD (pozostali).',
    'scheduleC.se.out.church': 'Dochód pracowników kościoła oraz zasady dla duchownych i członków zakonów.',
    'scheduleC.se.out.optional-methods': 'Metody opcjonalne dla gospodarstw rolnych i innych działalności.',
    'scheduleC.se.out.line-31': 'To, co doradca jeszcze zmienia w wierszu 31: biuro w domu nie jest odjęte, a amortyzacja to kwota z ksiąg, nie podatkowa.',
    'scheduleC.se.out.not-subject': 'Dochód w Schedule C nieobjęty tym podatkiem: pracownika ustawowego (statutory employee) i opłaty notariusza.',
    'scheduleC.se.source': 'Na podstawie Schedule SE {year} z instrukcją, obwieszczenia Social Security Administration na {year} i Form 1040-ES ({year}), sprawdzono {checked}.',
    'scheduleC.source': 'Z formularza i instrukcji IRS, sprawdzone {checked}:',
    'scheduleC.line.1': 'Przychody brutto ze sprzedaży',
    'scheduleC.line.2': 'Zwroty i rabaty',
    'scheduleC.line.3': 'Wiersz 1 minus wiersz 2',
    'scheduleC.line.4': 'Koszt sprzedanych towarów (z wiersza 42)',
    'scheduleC.line.5': 'Zysk brutto',
    'scheduleC.line.6': 'Inne przychody',
    'scheduleC.line.7': 'Dochód brutto',
    'scheduleC.line.8': 'Reklama',
    'scheduleC.line.9': 'Wydatki na samochody osobowe i ciężarowe',
    'scheduleC.line.10': 'Prowizje i opłaty',
    'scheduleC.line.11': 'Praca zlecona',
    'scheduleC.line.12': 'Wyczerpanie złóż',
    'scheduleC.line.13': 'Amortyzacja i odliczenie z sekcji 179',
    'scheduleC.line.14': 'Programy świadczeń pracowniczych (poza wierszem 19)',
    'scheduleC.line.15': 'Ubezpieczenia (poza zdrowotnym)',
    'scheduleC.line.16a': 'Odsetki: kredyt hipoteczny (dla banków itp.)',
    'scheduleC.line.16b': 'Odsetki: kredyt na pojazd',
    'scheduleC.line.16c': 'Odsetki: pozostałe',
    'scheduleC.line.17': 'Usługi prawne i doradcze',
    'scheduleC.line.18': 'Wydatki biurowe',
    'scheduleC.line.19': 'Plany emerytalne i podziału zysków',
    'scheduleC.line.20a': 'Najem lub leasing: pojazdy, maszyny i sprzęt',
    'scheduleC.line.20b': 'Najem lub leasing: pozostałe nieruchomości firmowe',
    'scheduleC.line.21': 'Naprawy i konserwacja',
    'scheduleC.line.22': 'Materiały (nieujęte w części III)',
    'scheduleC.line.23': 'Podatki i licencje',
    'scheduleC.line.24a': 'Podróże',
    'scheduleC.line.24b': 'Posiłki do odliczenia',
    'scheduleC.line.25': 'Media',
    'scheduleC.line.26': 'Wynagrodzenia (pomniejszone o ulgi zatrudnieniowe)',
    'scheduleC.line.27a': 'Odliczenie za energooszczędne budynki komercyjne (formularz 7205)',
    'scheduleC.line.27b': 'Inne wydatki (z wiersza 48)',
    'scheduleC.line.28': 'Wydatki razem przed wydatkami na firmowe użycie domu',
    'scheduleC.line.29': 'Wstępny zysk lub (strata)',
    'scheduleC.line.30': 'Wydatki na firmowe użycie domu',
    'scheduleC.line.31': 'Zysk netto lub (strata)',
    'scheduleC.line.35': 'Zapasy na początek roku',
    'scheduleC.line.36-39': 'Zakupy, robocizna, materiały i inne koszty (wiersze 36–39 łącznie)',
    'scheduleC.line.40': 'Suma wierszy 35–39',
    'scheduleC.line.41': 'Zapasy na koniec roku',
    'scheduleC.line.42': 'Koszt sprzedanych towarów',
    'orgType.tt133': 'Małe lub średnie przedsiębiorstwo (okólnik 133/2016)',
    'orgType.tt99': 'Przedsiębiorstwo według okólnika 99/2025',
    'orgType.brings.tt99': 'Okólnik 99/2025 wnosi własny plan kont i własne sprawozdania: B01-DN, B02-DN i B03-DN. Przechodzisz z okólnika 200/2014? Poproś swojego agenta o przygotowanie zapisu otwarcia z ostatniego zestawienia obrotów i sald TT200: przygotuje szkic do przejrzenia i zatwierdzenia, a nic nie zostanie zaksięgowane, dopóki go nie zatwierdzisz.',
    'orgType.brings.household': 'Okólnik 152/2025: księgi według statusu podatkowego (S1a-HKD, S2a-HKD albo S2b-HKD do S2e-HKD; S3a-HKD przy innych podatkach) na stronie Księgi rachunkowe, a księga przychodów i próg 1 mld na stronie Księgi i podatki gospodarstwa. Status podatkowy wybierasz tam po utworzeniu firmy.',
    'orgType.bringsMade.household': 'Okólnik 152/2025: księgi według statusu podatkowego (S1a-HKD, S2a-HKD albo S2b-HKD do S2e-HKD; S3a-HKD przy innych podatkach) na stronie Księgi rachunkowe, a księga przychodów i próg 1 mld na stronie Księgi i podatki gospodarstwa, gdzie wybierasz status podatkowy.',
    'orgType.brings.nonprofit': 'Nonprofit: dla organizacji 501(c)(3). Aktywa netto zamiast kapitału własnego oraz Sprawozdanie z działalności i Sprawozdanie z sytuacji finansowej. Płace nie naliczają FUTA, którego organizacja 501(c)(3) nie płaci; inna organizacja 501(c) płaci FUTA i nie jest jeszcze obsługiwana.',
    'orgType.brings.micro': 'Okólnik 58/2026: księgi, a dla grup podatkowych 2 i 4 sprawozdania B01-DNSN i B02-DNSN, według grupy podatkowej firmy (metody VAT i metody CIT). Rok obrotowy rozpoczęty przed 1 lipca 2026 podlega okólnikowi 132/2018.',
    'setup.typeBrings': 'Co obejmuje',
    'orgType.micro': 'Mikroprzedsiębiorstwo (okólnik 58/2026)',
    'orgType.household': 'Działalność gospodarstwa domowego (okólnik 152/2025)',
    'orgType.cooperative': 'Spółdzielnia (wersja zapoznawcza)',
    'orgType.sole-proprietor': 'Jednoosobowa działalność lub jednoosobowa LLC',
    'orgType.partnership': 'Spółka osobowa lub wieloosobowa LLC',
    'orgType.s-corp': 'Spółka typu S (S corporation)',
    'orgType.c-corp': 'Spółka typu C (C corporation)',
    'orgType.nonprofit': 'Organizacja non-profit',
    'orgType.private-foundation': 'Fundacja prywatna (składa formularz 990-PF)',
    'orgType.brings.private-foundation': 'Organizacja 501(c)(3), która udziela grantów z własnych inwestycji, np. fundacja rodzinna lub firmowa. Zachowuje plan kont non-profit i dodaje konta dla inwestycji, grantów do wypłaty oraz podatku od dochodu netto z inwestycji (excise tax).',
    'orgType.foundationNotCovered': 'Jeszcze nieobsługiwane: prywatne fundacje operacyjne (private operating foundations), zwolnione fundacje operacyjne (exempt operating foundations) i trusty charytatywne traktowane jak fundacje. W tych sprawach współpracuj ze swoim doradcą podatkowym w USA.',
    'orgType.inSentence.private-foundation': 'fundacja prywatna',
    'orgType.inSentence.nonprofit': 'organizacja non-profit',
    'setup.orgType': 'Rodzaj organizacji',
    'setup.chartLater': 'Później typ z innym planem kont można wybrać tylko wtedy, gdy nic nie używa kont tego planu: po zaksięgowaniu zapisu plan kont zostaje.',
    'setup.microEligibilityBasis': 'Rozporządzenie 80/2021 art. 5 ust. 1, w opublikowanej wersji, oznaczone jako obowiązujące. Nie znaleźliśmy późniejszej zmiany, ale mówią o tym tylko źródła wtórne: to pytanie do Twojego księgowego.',
    'setup.microEligibility': 'Kto jest mikroprzedsiębiorstwem (rozporządzenie 80/2021 art. 5 ust. 1), uwaga, nigdy warunek: średnio najwyżej 10 ubezpieczonych pracowników w roku oraz roczny przychód ogółem albo kapitał ogółem w granicy sektora. Rolnictwo, leśnictwo, rybołówstwo; przemysł i budownictwo: przychód do 3 mld đồng albo kapitał do 3 mld đồng. Handel i usługi: przychód do 10 mld đồng albo kapitał do 3 mld đồng. Firma sama deklaruje swoją wielkość (art. 10): Pacioli tego nie sprawdza.',
    'setup.orgTypeNotYet': '{type}: jeszcze niedostępny',
    'setup.chartOfType': 'Plan kont: {chart}. Wynika z rodzaju.',
    'setup.orgTypesLater': 'Jeszcze niedostępne, każdy rodzaj ma swoje zgłoszenie w Pacioli: {list}.',
    'setup.issueRef': 'zgłoszenie {issue}',
    'setup.countryHelpTypes': 'Kraj proponuje poniżej walutę, rok obrotowy i format daty oraz swoje rodzaje organizacji: rodzaj decyduje o planie kont. Walutę i rok obrotowy można zmienić.',
    'settings.orgType.chartStays': 'Plan kont pozostaje: {chart}.',
    'settings.orgType.chartChanges': 'Plan kont zmieni się na: {chart}. Wszystkie konta zostaną zastąpione jego kontami, wraz z kontami domyślnymi. Pacioli odmówi, gdy coś zaksięgowano lub jakiś zapis używa konta.',
    'settings.orgType.chartBecomes': 'Plan kont będzie taki: {chart}. Jeśli firma ma inny, wszystkie konta zostaną zastąpione jego kontami, wraz z kontami domyślnymi; Pacioli odmówi, gdy coś zaksięgowano lub jakiś zapis używa konta.',
    'settings.orgType.changedChart': 'Rodzaj organizacji: {type}; plan kont: {chart}. Zapisano jako {id}.',
    'setup.issue.typeNoPack': 'Ten rodzaj nie ma jeszcze pakietu w Pacioli. Wybierz taki, który ma.',
    'setup.issue.typeRequired': 'Wybierz rodzaj organizacji.',
    'settings.orgType.title': 'Rodzaj organizacji',
    'settings.orgType.what': 'Od niego zależy plan kont. Zmiana zastępuje plan kont planem nowego rodzaju, tylko gdy nic nie zaksięgowano i żaden zapis nie używa jego kont.',
    'settings.orgType.whatKeeps':
      'Ten rodzaj zachowuje plan kont {chart} pod spodem: żadne konto nie jest zastępowane, a zaksięgowane zapisy zostają bez zmian.',
    'settings.orgType.whatToday':
      'Zmiana obowiązuje od dziś.',
    'settings.orgType.householdToday': 'Zmiana obowiązuje od dziś: księgi i formularze okólnika 133 przestają dotyczyć tej firmy, a zamiast nich prowadzi ona księgi działalności gospodarstwa domowego okólnika 152.',
    'settings.orgType.none': 'nie ustawiono',
    'settings.orgType.new': 'Rodzaj',
    'settings.orgType.change': 'Zmień rodzaj',
    'settings.orgType.confirm': 'Zmienić rodzaj organizacji? Nowy rodzaj: {type}',
    'settings.orgType.confirmWhat': 'Jeśli plan kont rodzaju nie jest planem tej firmy, wszystkie konta zostaną zastąpione planem rodzaju, wraz z kontami domyślnymi. Pacioli odmówi, gdy coś zaksięgowano lub jakiś zapis używa konta.',
    'settings.orgType.changed': 'Rodzaj organizacji: {type}. Zapisano jako {id}.',
    'settings.orgType.log': 'Rodzaj organizacji: {from} → {to}',
    'settings.orgType.logChart': '(plan kont: {from} → {to})',
    'settings.orgType.ownChart': 'własny plan kont firmy',
    'settings.orgType.refused.POSTED_ENTRIES': 'Nie można zmienić rodzaju: zmieniłby się plan kont ({from} → {to}), a firma ma zaksięgowane zapisy, które zostają na swoich kontach. Nic nie zmieniono.',
    'settings.orgType.refused.ACCOUNTS_IN_USE': 'Nie można zmienić rodzaju: zmieniłby się plan kont ({from} → {to}), a jego konta są w użyciu ({inUse}). Pacioli zastępuje plan kont tylko, gdy nic go nie używa. Nic nie zmieniono.',
    'settings.orgType.refused.PACK_NOT_YET': '{type} nie ma jeszcze pakietu w Pacioli: przyjdzie ze zgłoszeniem {issue}. Nic nie zmieniono.',
    'settings.orgType.refused.UNKNOWN_TYPE': 'Kraj tej firmy nie ma takiego rodzaju. Nic nie zmieniono.',
    'settings.orgType.held': 'Od {date}: {type}',
    'settings.orgType.heldWhy': 'Zmiana na mikroprzedsiębiorstwo lub z niego czeka na początek roku obrotowego (okólnik 58/2026 art. 4 ust. 3–4): w tym roku są zaksięgowane zapisy. Do tego dnia rodzaj zostaje taki jak teraz.',
    'settings.orgType.heldSet': 'Ustawiono zmianę na {type} od {date}, początku roku obrotowego: w tym roku są zaksięgowane zapisy. Do tego dnia rodzaj zostaje: {now}. Zapisano jako {id}.',
    'settings.orgType.heldAlready': 'Nic nie zmieniono: zmiana na {type} od {date} jest już ustawiona. Do tego dnia rodzaj zostaje: {now}.',
    'settings.orgType.takenBack': 'Zmiana czekająca na {date} została cofnięta: rodzaj zostaje: {now}. Zapisano jako {id}.',
    'settings.orgType.takeBackHelp': 'Wybranie obecnego rodzaju cofa zmianę na: {type}, od {date}.',
    'settings.orgType.confirmTakeBack': 'Cofnąć zmianę na: {type}, od {date}?',
    'settings.orgType.takeBackSend': 'Tak, cofnij',
    'settings.orgType.confirmWaitsNow': 'Zmiana na mikroprzedsiębiorstwo lub z niego obowiązuje od początku roku obrotowego. W tym roku obrotowym nic jeszcze nie zaksięgowano, więc ta zmiana obowiązuje od jego początku, {date} (okólnik 58/2026 art. 4 ust. 3–4).',
    'settings.orgType.confirmWaitsNext': 'Zmiana na mikroprzedsiębiorstwo lub z niego obowiązuje od początku roku obrotowego. W tym roku obrotowym są już księgowania, więc ta zmiana obowiązuje od {date}, początku następnego; do tego czasu rodzaj pozostaje bez zmian (okólnik 58/2026 art. 4 ust. 3–4).',
    'settings.orgType.logFrom': 'Rodzaj organizacji: {from} → {to}, od {date}',
    'settings.orgType.logTakenBack': 'Cofnięto: zmianę na {type} od {date}; rodzaj pozostaje: {stays}',
    'settings.microGroup.log': 'Grupa podatkowa: {from} → {to}, od {date}',
    'settings.microGroup.logGroup': '{group} ({words})',
    'books.micro.span': 'Od {from} do {to}: grupa podatkowa {group} ({words}); ta firma prowadzi {books}.',
    'books.micro.spanNoGroup': 'Od {from} do {to}: nie ustawiono grupy podatkowej, więc nie prowadzi się żadnej księgi okólnika 58.',
    'books.micro.setGroup': 'Ustaw grupę podatkową',
    'home.microSize.title': 'Ta firma może być za duża na mikroprzedsiębiorstwo',
    'home.microSize.capital': 'Według ksiąg kapitał przekracza limit, a nie ma przychodu z pełnego roku, który można by uwzględnić. Jeśli firma już się nie kwalifikuje, jej zasady rachunkowości zmienią się od {from}.',
    'home.microSize.any': 'Według ksiąg przychód i kapitał przekraczają limity. Jeśli firma już się nie kwalifikuje, jej zasady rachunkowości zmienią się od {from}.',
    'home.microSize.action': 'Zobacz kwoty',
    'home.unchecked.microSize': 'limitów wielkości mikroprzedsiębiorstwa',
    'microSize.title': 'Ta firma może być za duża na mikroprzedsiębiorstwo',
    'microSize.titleSome': 'Sprawdź limity wielkości dla swojej głównej działalności',
    'microSize.limit.tradeServices': 'Handel i usługi: przychód do {revenue} lub kapitał do {capital}.',
    'microSize.limit.agricultureIndustryConstruction': 'Rolnictwo, leśnictwo, rybołówstwo, przemysł i budownictwo: przychód do {revenue} lub kapitał do {capital}.',
    'microSize.over': 'Limity przekroczone.',
    'microSize.within': 'W limitach.',
    'microSize.next': 'Jeśli firma już się nie kwalifikuje, jej zasady rachunkowości zmienią się od {from}.',
    'microSize.nextSome': 'Jeśli księgi mieszczą się w limitach dla głównej działalności, nie musisz tu nic robić. Jeśli je przekraczają i firma już się nie kwalifikuje, jej zasady rachunkowości zmienią się od {from}.',
    'microSize.more': 'Więcej na ten temat',
    'microSize.keeps': 'Do końca roku obrotowego, {until}, firma prowadzi księgi z okólnika 58. Od {from} firma, która już się nie kwalifikuje, stosuje okólnik 133 albo okólnik 99 (okólnik 58/2026, art. 4 ust. 2). Przed zmianą zapytaj księgowego.',
    'microSize.last': 'Poprzedni rok obrotowy, od {from} do {to}: przychód {revenue}, kapitał {capital}.',
    'microSize.lastCapital': 'Kapitał na dzień {date}: {capital}. Pacioli nie ma przychodu z pełnego roku, więc liczy się sam kapitał.',
    'microSize.soFar': 'Bieżący rok obrotowy do tej pory, od {from} do {to}: przychód {revenue}, kapitał {capital}. Te kwoty mogą się jeszcze zmienić.',
    'microSize.unknown': 'Pacioli nie zna głównej działalności ani liczby ubezpieczonych pracowników (średnio najwyżej {n}). Firma sama deklaruje swoją wielkość (dekret 80/2021, art. 5 i 10).',
    'microSize.settings': 'Wybierz typ organizacji w Ustawieniach',
    'microSize.failed': 'Pacioli nie sprawdził wielkości firmy względem limitów mikroprzedsiębiorstwa. Odśwież stronę, aby spróbować ponownie.',
    'microUntaken.title': 'Zapisy, których nie ma w żadnej wymaganej księdze',
    'microUntaken.allIn': 'Od {from} do {to} każdy zapis jest w co najmniej jednej księdze wymaganej dla grupy podatkowej.',
    'microUntaken.allInGroupDays': 'Od {from} do {to}, w dniach z grupą podatkową, każdy zapis jest w co najmniej jednej wymaganej księdze.',
    'microUntaken.usual': 'To normalne: każda księga obejmuje tylko część zapisów. Wszystkie są w księdze głównej. Zapisy zamknięcia nie są liczone.',
    'microUntaken.noneInNoBook': 'Każdy z nich pasuje do księgi opcjonalnej.',
    'microUntaken.accounts': 'konta {accounts}',
    'microUntaken.more': 'Pokaż więcej zapisów',
    'microUntaken.count.one': 'Od {from} do {to} {count} zapisu nie ma w żadnej księdze wymaganej dla grupy podatkowej.',
    'microUntaken.count.few': 'Od {from} do {to} {count} zapisów nie ma w żadnej księdze wymaganej dla grupy podatkowej.',
    'microUntaken.count.many': 'Od {from} do {to} {count} zapisów nie ma w żadnej księdze wymaganej dla grupy podatkowej.',
    'microUntaken.count.other': 'Od {from} do {to} {count} zapisu nie ma w żadnej księdze wymaganej dla grupy podatkowej.',
    'microUntaken.wouldHold.one': '(opcjonalna) objęłaby {count} z nich.',
    'microUntaken.wouldHold.few': '(opcjonalna) objęłaby {count} z nich.',
    'microUntaken.wouldHold.many': '(opcjonalna) objęłaby {count} z nich.',
    'microUntaken.wouldHold.other': '(opcjonalna) objęłaby {count} z nich.',
    'microUntaken.inNoBook.one': '{count} nie ma w żadnej księdze z okólnika 58, także opcjonalnej. Przejrzyj go z księgowym:',
    'microUntaken.inNoBook.few': '{count} nie ma w żadnej księdze z okólnika 58, także opcjonalnej. Przejrzyj je z księgowym:',
    'microUntaken.inNoBook.many': '{count} nie ma w żadnej księdze z okólnika 58, także opcjonalnej. Przejrzyj je z księgowym:',
    'microUntaken.inNoBook.other': '{count} nie ma w żadnej księdze z okólnika 58, także opcjonalnej. Przejrzyj je z księgowym:',
    'settings.microGroup.title': 'Grupa podatkowa (okólnik 58/2026)',
    'settings.microGroup.what': 'Mikroprzedsiębiorstwo prowadzi księgi okólnika 58 według grupy podatkowej: metody VAT i CIT według prawa podatkowego (art. 4 ust. 1). Grupa zmienia się w dniu zmiany metod.',
    'settings.microGroup.state': 'Grupa podatkowa {group} ({words}), od {date}',
    'settings.microGroup.tt132Wait':
      'Ten rok obrotowy zaczął się {start} i obowiązuje w nim okólnik 132/2018, więc nie ma grupy podatkowej: grupy okólnika 58 zaczynają się od {date}.',
    'settings.microGroup.notYet':
      'Grupy podatkowe okólnika 58 obowiązują tę firmę od {date}.',
    'settings.microGroup.next':
      'Od {date}: grupa podatkowa {group} ({words}).',
    'settings.microGroup.recorded':
      'Zapisano od {recorded}; obowiązuje od {date}, gdy zaczynają się księgi okólnika 58.',
    'settings.microGroup.choose': 'Grupa podatkowa',
    'settings.microGroup.option': 'Grupa {group}: {words}',
    'settings.microGroup.from': 'Od',
    'settings.microGroup.required': 'Wybierz grupę.',
    'settings.microGroup.save': 'Ustaw grupę podatkową',
    'settings.microGroup.saved': 'Grupa podatkowa {group} ({words}) od {date}. Zapisano jako {id}.',
    'settings.microGroup.refused.TT132_YEAR':
      'Grupa podatkowa obowiązuje od {date}: grupy podatkowe z okólnika 58/2026 zaczynają się od pierwszego roku obrotowego spółki według niego, a {from} przypada na rok według okólnika 132/2018. Nic nie zmieniono.',
    'settings.microGroup.refused.BEFORE_BOOKS_START':
      'Grupa podatkowa obowiązuje od {date}: {from} jest przed początkiem ksiąg spółki (okólnik 58/2026). Nic nie zmieniono.',
    'settings.microGroup.ownerOnly': 'Grupę podatkową ustawia tylko właściciel.',
    'settings.orgType.refused.CHANGE_PENDING': 'Zmiana na {held} od {date} jest już ustawiona. Najpierw ją cofnij (wybierz {now}). Nic nie zmieniono.',
    'settings.orgType.sElectionRule': 'Wybór statusu spółki typu S (S election) obowiązuje od pierwszego dnia roku podatkowego: tego, na który IRS go przyjął (IRC §1362(b); instrukcja do formularza 2553, „When To Make the Election” i pozycja E).',
    'settings.orgType.sElectionFrom': 'Od kiedy obowiązuje wybór statusu spółki typu S',
    'settings.orgType.sElectionThisYear': 'Od {date}, początku tego roku obrotowego',
    'settings.orgType.sElectionNextYear': 'Od {date}, początku następnego roku obrotowego',
    'settings.orgType.sElectionLate': 'Spóźniony wybór na ten rok zapisuje się tak samo; czy IRS przyjmie go na ten rok, to sprawa Twojego doradcy podatkowego (formularz 2553 składa się najpóźniej 2 miesiące i 15 dni od początku roku; późniejszy wymaga zwolnienia z uzasadnionej przyczyny).',
    'settings.orgType.sElectionMissing': 'Wybierz, od kiedy obowiązuje wybór statusu spółki typu S: od początku tego roku obrotowego albo następnego.',
    'settings.orgType.confirmSElectionThisYear': 'Firma zostanie zapisana jako spółka typu S od {date}, początku tego roku obrotowego.',
    'settings.orgType.confirmSElectionNextYear': 'Firma zostanie zapisana jako spółka typu S od {date}, początku następnego roku obrotowego. Do tego dnia rodzaj zostaje: {now}.',
    'settings.orgType.sElectionDone': 'Zmieniono na {type} od {date}, początku tego roku obrotowego. Zapisano jako {id}.',
    'settings.orgType.sElectionSet': 'Ustawiono zmianę na {type} od {date}, początku następnego roku obrotowego. Do tego dnia rodzaj zostaje: {now}. Zapisano jako {id}.',
    'settings.orgType.heldWhySElection': 'Wybór statusu spółki typu S obowiązuje od pierwszego dnia roku podatkowego (IRC §1362(b)), a ten zapisano od początku następnego roku obrotowego. Do tego dnia rodzaj zostaje taki jak teraz.',
    'settings.orgType.refused.S_ELECTION_FROM_NEEDED': 'Wybór statusu spółki typu S obowiązuje od pierwszego dnia roku podatkowego (IRC §1362(b)): wybierz początek tego roku obrotowego ({thisYear}) albo następnego ({nextYear}). Nic nie zmieniono.',
    'settings.orgType.refused.S_ELECTION_FROM_NOT_HERE': 'Początek roku obrotowego wybiera się tylko przy zmianie na spółkę typu S. Nic nie zmieniono.',
    'settings.orgType.refused.TYPE_CHANGED_THIS_YEAR': 'W tym roku obrotowym rodzaj zmienił się już {changedOn}, więc wybór statusu spółki typu S nie może sięgać wstecz do {thisYear} ponad tę zmianę. Wybierz początek następnego roku obrotowego albo zapytaj doradcę podatkowego, jak podzielić rok. Nic nie zmieniono.',
    'settings.orgType.foundationRule': 'Zeznanie fundacji prywatnej (formularz 990-PF) obejmuje cały rok podatkowy, więc zmiana zaczyna się pierwszego dnia roku obrotowego.',
    'settings.orgType.foundationFrom': 'Od kiedy obowiązuje zmiana',
    'settings.orgType.foundationPreparerInto': 'Czy IRS traktuje organizację jako fundację prywatną od tego dnia, to pytanie do Twojego doradcy podatkowego w USA.',
    'settings.orgType.foundationPreparerOut': 'Czy IRS przestaje traktować organizację jako fundację prywatną od tego dnia, to pytanie do Twojego doradcy podatkowego w USA.',
    'settings.orgType.foundationFromMissing': 'Wybierz, od kiedy obowiązuje zmiana: od początku tego roku obrotowego albo następnego.',
    'settings.orgType.confirmFoundationThisYear': 'Firma zostanie zapisana od {date}, początku tego roku obrotowego, jako: {type}.',
    'settings.orgType.confirmFoundationNextYear': 'Firma zostanie zapisana od {date}, początku następnego roku obrotowego, jako: {type}. Do tego dnia rodzaj zostaje: {now}.',
    'settings.orgType.foundationDone': 'Zmieniono od {date}, początku tego roku obrotowego. Nowy rodzaj: {type}. Zapisano jako {id}.',
    'settings.orgType.foundationSet': 'Ustawiono zmianę od {date}, początku następnego roku obrotowego. Nowy rodzaj: {type}. Do tego dnia rodzaj zostaje: {now}. Zapisano jako {id}.',
    'settings.orgType.foundationAccounts': 'Dodano dla fundacji prywatnej: {accounts}.',
    'settings.orgType.heldWhyFoundation': 'Zmiana na fundację prywatną lub z niej zaczyna się pierwszego dnia roku obrotowego, a tę zapisano od {date}. Do tego dnia rodzaj zostaje: {now}.',
    'settings.orgType.foundationAccountsStay': 'Konta dodane dla fundacji prywatnej zostają w planie kont.',
    'settings.orgType.refused.FOUNDATION_FROM_NEEDED': 'Zmiana na fundację prywatną zaczyna się pierwszego dnia roku obrotowego: wybierz {thisYear} albo {nextYear}. Nic nie zmieniono.',
    'settings.orgType.refused.FOUNDATION_FROM_NEEDED_OUT': 'Zmiana z fundacji prywatnej na organizację non-profit zaczyna się pierwszego dnia roku obrotowego: wybierz {thisYear} albo {nextYear}. Nic nie zmieniono.',
    'settings.orgType.refused.TYPE_CHANGED_THIS_YEAR_FOUNDATION': 'Rodzaj zmienił się już {changedOn} w tym roku obrotowym, więc ta zmiana nie może zacząć się przed tym dniem, {thisYear}. Wybierz początek następnego roku obrotowego albo zapytaj doradcę podatkowego w USA, jak podzielić rok. Nic nie zmieniono.',
    'settings.orgType.refused.FOUNDATION_ACCOUNT_CONFLICT': '{account} ma numer lub nazwę potrzebną kontom fundacji prywatnej. Nadaj mu inny numer lub nazwę w planie kont (albo zapytaj księgowego), a potem zmień rodzaj ponownie. Nic nie zmieniono: rodzaj zostaje: {now} i nie dodano żadnego konta.',
    'settings.orgType.refused.FOUNDATION_ACCOUNT_CLOSED': '{account} jest zamknięte, a fundacja prywatna potrzebuje go otwartego. Otwórz je ponownie w planie kont (albo zapytaj księgowego), a potem zmień rodzaj ponownie. Nic nie zmieniono: rodzaj zostaje: {now} i nie dodano żadnego konta.',
    'settings.orgType.refused.FOUNDATION_CHART_UNKNOWN': 'Plan kont tej firmy nie ma miejsca na konta fundacji prywatnej: potrzebny jest plan kont {chart}. Zapytaj księgowego. Nic nie zmieniono.',
    'settings.orgType.refused.clash.numberRoot': '{account} jest w grupie {accountUnder}, a fundacja prywatna potrzebuje numeru {number} dla „{needs}” w grupie {needsUnder}. Nadaj kontu {account} inny numer w planie kont (albo zapytaj księgowego), a potem zmień rodzaj ponownie. Nic nie zmieniono: rodzaj zostaje: {now} i nie dodano żadnego konta.',
    'settings.orgType.refused.clash.numberKind': '{account} jest {accountIs} w grupie {accountUnder}, a fundacja prywatna potrzebuje numeru {number} dla {needsIs} „{needs}”. Nadaj kontu {account} inny numer w planie kont (albo zapytaj księgowego), a potem zmień rodzaj ponownie. Nic nie zmieniono: rodzaj zostaje: {now} i nie dodano żadnego konta.',
    'settings.orgType.refused.clash.name': 'Konto o nazwie „{needs}” już istnieje z innym numerem. Nadaj mu numer {number} albo zmień jego nazwę w planie kont (albo zapytaj księgowego), a potem zmień rodzaj ponownie. Nic nie zmieniono: rodzaj zostaje: {now} i nie dodano żadnego konta.',
    'settings.orgType.clashIs.group': 'grupą',
    'settings.orgType.clashIs.account': 'kontem',
    'settings.orgType.clashFor.group': 'grupy',
    'settings.orgType.clashFor.account': 'konta',
    'sCorp.shareholders.title': 'Udziałowcy',
    'sCorp.shareholders.on': 'Na dzień',
    'sCorp.shareholders.onDay': 'Kto ma udziały na dzień {date}',
    'sCorp.shareholders.who': 'Kto ma udziały',
    'sCorp.shareholders.name': 'Udziałowiec',
    'sCorp.shareholders.shares': 'Udziały',
    'sCorp.shareholders.percent': 'Część całości',
    'sCorp.shareholders.pct': '{percent}%',
    'sCorp.shareholders.total': 'Razem',
    'sCorp.shareholders.none': 'Brak udziałowców na dzień {date}.',
    'sCorp.changes.title': 'Zmiany, od najnowszej',
    'sCorp.changes.withdraw': 'Wycofaj…',
    'sCorp.changes.withdrawWhat': 'Wycofana zmiana zostaje w historii audytu i przestaje się liczyć. Wycofać można tylko najnowszą zmianę każdego udziałowca.',
    'sCorp.changes.withdrawSend': 'Wycofaj tę zmianę',
    'sCorp.changes.keep': 'Zostaw',
    'sCorp.changes.help': 'Zmiany nigdy się nie nadpisuje: aby poprawić wcześniejszą, wycofaj późniejsze, od najnowszej, a potem zapisz je ponownie w kolejności dat.',
    'sCorp.change.issued': 'Emisja dla {party} z {date}: od tego dnia {party} ma udziały w liczbie {shares}.',
    'sCorp.change.transferred': 'Przeniesienie z {date} od {from} do {to}: liczy się od {counts}.',
    'sCorp.change.correction': 'Korekta dla {party} od {date}: udziały w liczbie {shares}.',
    'sCorp.record.title': 'Nowa zmiana',
    'sCorp.record.open': 'Zapisz zmianę…',
    'sCorp.form.cancel': 'Anuluj',
    'sCorp.record.kind': 'Co się stało',
    'sCorp.record.issued': 'Nowe udziały wydane udziałowcowi',
    'sCorp.record.transferred': 'Udziały sprzedane lub przekazane przez jednego udziałowca drugiemu',
    'sCorp.record.party': 'Udziałowiec',
    'sCorp.record.from': 'Od (zbywający)',
    'sCorp.record.to': 'Do (nabywca)',
    'sCorp.record.partyHelp': 'Kontrahent tej firmy, pod nazwą z list. Nowego udziałowca dodaje jako kontrahenta Twój agent: poproś agenta o dodanie go (pod dokładnie tą nazwą), a potem zapisz tu udziały.',
    'sCorp.record.partyMissing': 'Podaj udziałowca.',
    'sCorp.record.sameParty': 'Przeniesienie idzie do innego udziałowca.',
    'sCorp.record.shares': 'Liczba udziałów',
    'sCorp.record.sharesBad': 'Liczba całkowita, co najmniej 1.',
    'sCorp.record.dateIssue': 'Dzień emisji',
    'sCorp.record.dateSale': 'Dzień sprzedaży',
    'sCorp.record.dateMissing': 'Podaj dzień.',
    'sCorp.record.counts': 'Przeniesienie z {date} liczy się od {counts}: w dniu sprzedaży udziały ma jeszcze zbywający.',
    'sCorp.record.save': 'Zapisz zmianę',
    'sCorp.saved.issued': 'Wydano {party} nowe udziały w liczbie {shares} dnia {date}. Zapisano jako {id}.',
    'sCorp.saved.transferred': 'Przeniesiono udziały w liczbie {shares} od {from} do {to} dnia {date}; liczy się od {counts}. Zapisano jako {id}.',
    'sCorp.saved.withdrawn': 'Wycofano: {change} Zapisano jako {id}.',
    'sCorp.aaa.title': 'AAA na początek roku',
    'sCorp.aaa.open': 'Podaj AAA na początek roku…',
    'sCorp.aaa.what': 'Rachunek skumulowanych korekt (AAA) na początek roku obrotowego: kwota z końca poprzedniego roku (Schedule M-2, wiersz 8, kolumna (a)), tak jak złożona. Formularz 1120-S zaczyna od niej AAA roku; Pacioli nigdy jej nie zgaduje.',
    'sCorp.aaa.stated': 'Rok obrotowy od {date}: {amount}',
    'sCorp.aaa.none': 'Jeszcze nic nie podano.',
    'sCorp.aaa.year': 'Rok obrotowy (rok, w którym się zaczyna)',
    'sCorp.aaa.yearBad': 'Rok, np. 2026.',
    'sCorp.aaa.amount': 'AAA na początek roku (może być ujemne)',
    'sCorp.aaa.first': 'Jeśli {year} to pierwszy rok firmy jako spółki S, podaj 0. Zostaw puste, aby usunąć wcześniej podaną kwotę.',
    'sCorp.aaa.amountBad': 'Dolary i centy, np. 12500.00 lub -300.00.',
    'sCorp.aaa.save': 'Podaj AAA na początek roku',
    'sCorp.saved.aaa': 'AAA na początek roku obrotowego od {date}: {amount}. Zapisano jako {id}.',
    'sCorp.saved.aaaCleared': 'Usunięto AAA na początek roku obrotowego od {date}. Zapisano jako {id}.',
    'sCorp.codes.title': 'Udziałowcy na liście płac',
    'sCorp.codes.open': 'Ustaw kod z listy płac…',
    'sCorp.codes.what': 'Który pracownik z listy płac jest którym udziałowcem, według anonimowego kodu z listy płac. Formularz 1120-S sprawdza, czy udziałowiec pracujący dla firmy dostaje wynagrodzenie.',
    'sCorp.codes.stated': '{party}: kod z listy płac {code}',
    'sCorp.codes.none': 'Żaden udziałowiec nie jest jeszcze przypisany do pracownika z listy płac.',
    'sCorp.codes.party': 'Udziałowiec',
    'sCorp.codes.code': 'Kod z listy płac',
    'sCorp.codes.help': 'Litery, cyfry, - i _, do 40 znaków: sam kod, nigdy imię ani numer dokumentu. Zostaw puste, aby usunąć wcześniej podany kod.',
    'sCorp.codes.codeBad': 'Użyj kodu z listy płac: litery, cyfry, - i _, do 40 znaków.',
    'sCorp.codes.save': 'Zapisz kod z listy płac',
    'sCorp.saved.code': 'Kod z listy płac dla {party}: {code}. Zapisano jako {id}.',
    'sCorp.saved.codeCleared': '{party} nie ma już kodu z listy płac. Zapisano jako {id}.',
    'sCorp.ownerOnly': 'Udziałowców, AAA na początek roku i kody z listy płac zapisuje tylko właściciel.',
    'sCorp.refused.notYet': 'Dnia {day} ta firma nie jest spółką typu S ({type}); jest nią od {from}. Użyj {from} lub późniejszego dnia. Nic nie zmieniono.',
    'sCorp.refused.notAnSCorp': 'Dnia {day} ta firma nie jest spółką typu S ({type}); te dane zapisuje się tylko dla spółki typu S, od dnia, w którym nią jest. Nic nie zmieniono.',
    'sCorp.refused.outOfOrder': '{party} ma już późniejszą zmianę: {later} Zmian nigdy się nie nadpisuje: wycofaj późniejsze, od najnowszej, zapisz zmianę z {date}, a potem zapisz je ponownie. Nic nie zmieniono.',
    'sCorp.refused.notHeld': 'Dnia {date} {party} ma udziały w liczbie {held}, więc nie może przenieść {shares}. Nic nie zmieniono.',
    'sCorp.refused.notLatest': 'Zmiany wycofuje się od najnowszej; najpierw wycofaj tę: {later} Nic nie zmieniono.',
    'sCorp.refused.aaaBeforeBooks': 'Rok obrotowy {year} zaczął się przed księgami tej firmy, które zaczynają się {books}. Podaj AAA z końca {previous} jako AAA na początek roku obrotowego {first} (0, jeśli {first} to pierwszy rok firmy). Nic nie zmieniono.',
    'sCorp.refused.codeTaken': 'Ten kod z listy płac jest już podany dla {party}: jeden kod to jeden pracownik. Nic nie zmieniono.',
    'sCorp.refused.noParty': '„{party}” nie jest kontrahentem tej firmy. Nowego udziałowca dodaje jako kontrahenta Twój agent: poproś agenta o dodanie go (pod dokładnie tą nazwą), a potem zapisz udziały ponownie. Nic nie zmieniono.',
    'partners.title': 'Wspólnicy',
    'partners.today.title': 'Wspólnicy dziś',
    'partners.today.partner': 'Wspólnik',
    'partners.today.type': 'Rodzaj',
    'partners.today.profit': 'Zysk',
    'partners.today.losses': 'Straty',
    'partners.today.since': 'Wspólnik od',
    'partners.today.none': 'Nie zapisano żadnych wspólników. Zapisz wszystkich wspólników od pierwszego dnia spółki, z udziałami sumującymi się do 100%.',
    'partners.today.left': 'Odszedł: {party}, ostatni dzień {date}.',
    'partners.type.general': 'Wspólnik z pełną odpowiedzialnością',
    'partners.type.limited': 'Wspólnik z ograniczoną odpowiedzialnością',
    'partners.type.llcMember': 'Członek LLC',
    'partners.typeIn.general': 'wspólnik z pełną odpowiedzialnością',
    'partners.typeIn.limited': 'wspólnik z ograniczoną odpowiedzialnością',
    'partners.typeIn.llcMember': 'członek LLC',
    'partners.change.from': 'Od {date}',
    'partners.change.share': '{party} ({type}): {percent} zysków i strat',
    'partners.change.shares': '{party} ({type}): {profit} zysków, {loss} strat',
    'partners.change.left': '{party}: ostatni dzień {date}, bez udziału od {from}.',
    'partners.changes.capital': 'Wspólnik, który odchodzi, zachowuje swój kapitał na koncie Partners’ Capital, dopóki nie zostanie wypłacony; wypłata wskazuje go z nazwy.',
    'partners.changes.title': 'Zmiany',
    'partners.changes.withdraw': 'Wycofaj…',
    'partners.changes.withdrawWhat': 'Wycofanie cofa tę zmianę: znowu liczą się udziały sprzed niej. Zmiana zostaje w historii audytu, oznaczona jako wycofana.',
    'partners.changes.withdrawSend': 'Wycofaj tę zmianę',
    'partners.changes.keep': 'Zostaw',
    'partners.changes.help': 'Zmiany wycofuje się od najnowszej. Aby poprawić wcześniejszą, wycofaj późniejsze, zapisz poprawkę, a potem zapisz je ponownie.',
    // task u126 (issue 123): how Form 1065 splits a year with a change.
    'partners.alloc.title': 'Podział roku przy zmianie udziałów',
    'partners.alloc.what': 'Gdy udziały zmieniają się w ciągu roku, formularz 1065 dzieli ten rok przy każdej zmianie (śródroczne zamknięcie ksiąg), chyba że wspólnicy uzgodnili na piśmie podział proporcjonalny do dni: zapisz to tutaj dla danego roku. Własne zamknięcie roku w księgach dzieli rok według dni, więc zeznanie może różnić się od ksiąg. Twój amerykański doradca podatkowy sprawdza, której metody używa zeznanie.',
    'partners.alloc.year.interim': '{year}: śródroczne zamknięcie ksiąg.',
    'partners.alloc.year.proration': '{year}: podział proporcjonalny do dni, wybrany na piśmie {date}.',
    'partners.alloc.others': 'Każdy inny rok: śródroczne zamknięcie ksiąg.',
    'partners.alloc.none': 'Każdy rok korzysta ze śródrocznego zamknięcia ksiąg.',
    'partners.alloc.open': 'Zapisz metodę dla roku…',
    'partners.alloc.taxYear': 'Rok podatkowy',
    'partners.alloc.method': 'Jak dzielony jest rok',
    'partners.alloc.interim': 'Śródroczne zamknięcie ksiąg (domyślnie)',
    'partners.alloc.proration': 'Podział proporcjonalny do dni, na podstawie pisemnego wyboru wspólników',
    'partners.alloc.selectedOn': 'Data pisemnego wyboru wspólników',
    'partners.alloc.selectedOnHelp': 'Najpóźniej w terminie złożenia zeznania z przedłużeniem: {due}.',
    'partners.alloc.whyProration': 'Gdzie przechowywany jest pisemny wybór',
    'partners.alloc.whyInterim': 'Dlaczego',
    'partners.alloc.whyHelpProration': 'Na przykład: zgoda wspólników, w księdze protokołów. To także powód zapisany w dzienniku.',
    'partners.alloc.whyHelpInterim': 'Na przykład: wspólnicy zostali przy metodzie domyślnej. To także powód zapisany w dzienniku.',
    'partners.alloc.yearSpan': '{year} ({from} – {to})',
    'partners.alloc.save': 'Zapisz metodę',
    'partners.alloc.cancel': 'Anuluj',
    'partners.alloc.dateMissing': 'Podaj datę, w której wspólnicy wybrali na piśmie podział proporcjonalny. Bez niej rok korzysta ze śródrocznego zamknięcia.',
    'partners.alloc.dateLate': 'Wybór dla roku {year} musi nastąpić najpóźniej {due}, w terminie złożenia zeznania z przedłużeniem. Późniejszy się nie liczy, więc rok {year} zostaje przy śródrocznym zamknięciu.',
    'partners.alloc.dateEarly': 'Wybór dla roku {year} następuje w tym roku lub później; ta data jest przed jego początkiem ({from}).',
    'partners.alloc.whyMissing': 'Podaj, gdzie przechowywany jest pisemny wybór, lub dlaczego, aby można to było później sprawdzić.',
    'partners.alloc.saved': 'Zapisano: {what} Wpis w dzienniku {id}.',
    'partners.alloc.savedNoId': 'Zapisano: {what}',
    'partners.alloc.same': 'Nic się nie zmieniło: {what}',
    'partners.notes.title': 'Jak Pacioli używa tych udziałów',
    'partners.notes.accounts':
      'Wszyscy wspólnicy mają jedno wspólne konto Partners’ Capital i jedno konto Partners’ Drawings. Każdy wiersz wskazuje swojego wspólnika, więc księga według wspólników pokazuje saldo każdego z nich (dane księgowe).',
    'partners.notes.guaranteedPayments':
      'Płatności gwarantowane to kwoty, które spółka płaci wspólnikowi za pracę lub za korzystanie z jego kapitału, niezależnie od zysku (Schedule K-1, pola 4a i 4b).',
    'partners.notes.split':
      'Gdy udziały zmieniają się w ciągu roku, zamknięcie roku w Pacioli dzieli wynik ksiąg według dni. Podgląd formularza 1065 dzieli natomiast rok przy każdej zmianie (śródroczne zamknięcie ksiąg, domyślne według przepisów wykonawczych do sekcji 706), chyba że właściciel zapisze, że wspólnicy wybrali na piśmie podział według dni na ten rok. Twój amerykański doradca podatkowy sprawdza, której metody używa zeznanie.',
    'partners.record.openFirst': 'Zapisz wspólników…',
    'partners.record.open': 'Zapisz zmianę wspólników…',
    'partners.record.titleFirst': 'Wspólnicy',
    'partners.record.title': 'Zmiana wspólników',
    'partners.record.from': 'Od',
    'partners.record.fromHelpFirst': 'Pierwszy dzień, od którego liczą się te udziały: zwykle pierwszy dzień spółki w tych księgach.',
    'partners.record.fromHelp': 'Pierwszy dzień, od którego liczą się nowe udziały. Musi przypadać po najnowszej zmianie ({date}).',
    'partners.record.fromMissing': 'Podaj pierwszy dzień, od którego liczą się te udziały.',
    'partners.record.afterLatest': 'Data „Od” musi przypadać po {date}, dniu najnowszej zmiany. Aby użyć wcześniejszego dnia, wycofaj zmiany od tego dnia, zaczynając od najnowszej, a potem zapisz je ponownie od niego.',
    'partners.record.partner': 'Wspólnik',
    'partners.record.type': 'Rodzaj',
    'partners.record.profit': 'Udział w zysku (%)',
    'partners.record.losses': 'Udział w stratach (%)',
    'partners.record.sameAsProfit': 'Jak w zysku',
    'partners.record.remove': 'Usuń',
    'partners.record.removeOne': 'Usuń: {party}',
    'partners.record.add': 'Dodaj wspólnika',
    'partners.record.help': 'Podaj wszystkich wspólników od tego dnia. Wspólnik, którego pominiesz, odszedł: jego ostatni dzień to dzień wcześniej.',
    'partners.record.partyHelp': 'Kontrahent tej firmy, pod nazwą z list. Nowego wspólnika dodaje jako kontrahenta Twój agent: poproś agenta o dodanie go (pod dokładnie tą nazwą), a potem zapisz tu wspólników.',
    'partners.record.totals': 'Zysk {profit} · Straty {losses}',
    'partners.record.notWhole': 'Udziały w {which} sumują się do {total}, a nie do 100%.',
    'partners.record.ofProfit': 'zysku',
    'partners.record.ofLosses': 'stratach',
    'partners.record.partyMissing': 'Podaj wspólnika.',
    'partners.record.twice': '{party} występuje dwa razy: podaj każdego wspólnika raz.',
    'partners.record.shareBad': 'Udział to procent od 0 do 100, z najwyżej dwoma miejscami po przecinku (np. 33,33).',
    'partners.record.save': 'Zapisz tych wspólników',
    'partners.saved.recorded': 'Zapisano udziały od {date}. Zapisano jako {id}.',
    'partners.saved.left': '{party} odszedł: jego ostatni dzień to {date}.',
    'partners.saved.withdrawn': 'Wycofano: zmianę od {date}. Zapisano jako {id}.',
    'partners.refused.noParty': '„{party}” nie jest kontrahentem tej firmy. Poproś agenta o dodanie go jako kontrahenta (pod dokładnie tą nazwą), a potem zapisz wspólników ponownie. Nic nie zmieniono.',
    'forms.statement.trialBalanceTT133': 'zestawienie obrotów i sald (TT133)',
    'forms.tie.columns': 'Wiersz {line}: {leftColumn} to {leftAmount}, a {rightColumn} to {rightAmount}, różnica {difference}.',
    'forms.pdf': 'Zapisz jako PDF',
    'credentials.read.form': 'Formularz sprawozdawczy {form}',
    'credentials.read.formPdf': 'Formularz sprawozdawczy {form} (PDF)',
    'nav.pitReturn': 'Deklaracje PIT (05/KK, 05/QTT)',
    'nav.citQuarters': 'CIT kwartalnie',
    'nav.citReturn': 'Zeznanie CIT',
    'pitReturn.title': 'Deklaracje PIT 05/KK-TNCN i 05/QTT-TNCN',
    'pitReturn.runsFrom': 'Księgi prowadzą płace według kont, nigdy według osób, więc te deklaracje powstają z list płac kwartału lub roku, które podajesz poniżej: jeden pracownik w wierszu, według anonimowego kodu. Cały rok wklejony raz służy też jego kwartałom. Pacioli odczytuje tylko kolumny wymienione poniżej, aby obliczyć deklarację, i niczego nie zachowuje. Imię i nazwisko ani żadna inna kolumna nie opuszczają tej strony.',
    'pitReturn.region': 'Region płacy minimalnej',
    'pitReturn.regionChoose': 'Wybierz region',
    'pitReturn.regionN': 'Region {region}',
    'pitReturn.regionHelp': 'Region firmy (vùng): ogranicza ubezpieczenie na wypadek bezrobocia, a więc dochód do opodatkowania.',
    'pitReturn.runs': 'Listy płac za {period}',
    'pitReturn.runsHelp': 'Wklej z arkusza albo CSV, z wierszem nagłówka. Nagłówki mogą być takie jak poniżej, po polsku, angielsku albo wietnamsku, albo jak w szablonie; pierwsze cztery są wymagane. Kwoty w pełnych đồng: „25 000 000”, „25,000,000” i końcowe „,00” są czytane tak samo.',
    'pitReturn.runColumnsTitle': 'Kolumny',
    'pitReturn.runColNeeded': 'wymagana',
    'pitReturn.runCol.month': 'Miesiąc',
    'pitReturn.runColWhat.month': 'Miesiąc płacy: 2026-10 albo samo 10.',
    'pitReturn.runCol.code': 'Kod',
    'pitReturn.runColWhat.code': 'Anonimowy kod pracownika, np. NV001: nigdy imię ani numer dokumentu.',
    'pitReturn.runCol.grossPay': 'Wynagrodzenie brutto',
    'pitReturn.runColWhat.grossPay': 'Wynagrodzenie za miesiąc przed podatkiem i składkami, z częścią zwolnioną z podatku.',
    'pitReturn.runCol.dependants': 'Osoby na utrzymaniu',
    'pitReturn.runColWhat.dependants': 'Liczba zgłoszonych osób na utrzymaniu (puste oznacza 0).',
    'pitReturn.runCol.insuranceSalary': 'Podstawa składek',
    'pitReturn.runColWhat.insuranceSalary': 'Podstawa składek, gdy jest inna niż wynagrodzenie brutto.',
    'pitReturn.runCol.taxExemptPay': 'Część zwolniona',
    'pitReturn.runColWhat.taxExemptPay': 'Część wynagrodzenia zwolniona z podatku; pomijana w dochodzie do opodatkowania.',
    'pitReturn.runCol.resident': 'Rezydent',
    'pitReturn.runColWhat.resident': 'tak albo nie (yes/no): nie dla nierezydenta, stawka 20% (puste oznacza tak).',
    'pitReturn.show': 'Pokaż deklarację',
    'pitReturn.template': 'Pobierz wzór',
    'pitReturn.problemsTitle': 'Nic nie wysłano. Popraw listy płac:',
    'pitReturn.problem.line': 'Wiersz {line}: {problem}',
    'pitReturn.problem.region': 'Wybierz region płacy minimalnej.',
    'pitReturn.problem.empty': 'Wklej listy płac: wiersz nagłówka, potem jeden pracownik w wierszu.',
    'pitReturn.problem.columns': 'w nagłówku brak: {columns}.',
    'pitReturn.problem.month': '„{month}” nie jest miesiącem okresu {quarter}: wpisz miesiąc jako {example} albo {number}.',
    'pitReturn.problem.code': '„{code}” nie jest anonimowym kodem: litery, cyfry, „-” i „_”, bez spacji, bez ciągu 9 lub więcej cyfr (nigdy nazwisko, numer dokumentu ani konto bankowe).',
    'pitReturn.problem.amount': '{column} nie jest kwotą w pełnych đồng.',
    'pitReturn.problem.dependants': 'dependants „{value}” nie jest liczbą od 0 do 20.',
    'pitReturn.problem.resident': 'resident „{value}” nie jest yes ani no.',
    'pitReturn.problem.twice': '{code} występuje w {month} dwa razy.',
    'pitReturn.refused.beforeForm': 'Pacioli podaje tę deklarację od 2026-Q3, według okólnika 89/2026. Wcześniejsze kwartały używają wcześniejszych wzorów, których Pacioli nie sprawdził.',
    'pitReturn.refused.quarterly': '05/KK-TNCN deklaruje kwartał, nie miesiąc (okólnik 89/2026 art. 22.1(a)).',
    "pitReturn.refused.notVietnam": "Ta deklaracja jest przeznaczona dla firmy w Wietnamie.",
    'pitReturn.people.one': '{count} osoba',
    'pitReturn.people.few': '{count} osoby',
    'pitReturn.people.many': '{count} osób',
    'pitReturn.people.other': '{count} osoby',
    'pitReturn.period': 'Kwartał od {from} do {to}, w {currency}.',
    'pitReturn.line.15': 'Liczba wszystkich pracowników, którym wypłacono wynagrodzenie',
    'pitReturn.line.16': 'W tym: rezydenci z umową o pracę',
    'pitReturn.line.17': 'Liczba osób, od których pobrano podatek',
    'pitReturn.line.18': 'Rezydenci',
    'pitReturn.line.19': 'Nierezydenci',
    'pitReturn.line.20': 'Łączny dochód do opodatkowania wypłacony',
    'pitReturn.line.21': 'Rezydenci',
    'pitReturn.line.22': 'Nierezydenci',
    'pitReturn.line.29': 'Dochód do opodatkowania wypłacony osobom, od których pobiera się podatek',
    'pitReturn.line.30': 'Rezydenci',
    'pitReturn.line.31': 'Nierezydenci',
    'pitReturn.line.32': 'Podstawa opodatkowania',
    'pitReturn.line.33': 'Rezydenci',
    'pitReturn.line.34': 'Nierezydenci',
    'pitReturn.line.35': 'Podatek PIT do pobrania w okresie',
    'pitReturn.line.42': 'Łączny pobrany podatek PIT',
    'pitReturn.line.43': 'Rezydenci',
    'pitReturn.line.44': 'Nierezydenci',
    'pitReturn.secondaryWhy': '{lines}: wzór nie określa, kim są „osoby, od których pobiera się podatek”; tu przyjęto osoby, od których pobrano podatek. Potwierdza to wietnamski księgowy.',
    'pitReturn.notFilled.23': 'Ubezpieczenia na życie i inne nieobowiązkowe od ubezpieczycieli spoza Wietnamu: listy płac ich nie zawierają, więc 0.',
    'pitReturn.notFilled.24': 'Dochody zwolnione według rodzaju: listy płac tego nie mówią. Ich część wolna od podatku jest pominięta w [20]; księgowy ustala, czy coś z niej należy do [24]–[28].',
    'pitReturn.notFilled.36': 'Podatek zwolniony (kadra wysokich technologii i przemysłu cyfrowego i inni): nie ma go w listach płac, więc 0 i [42] = [35].',
    'pitReturn.peopleTitle': 'Osoby',
    'pitReturn.peopleWhat': 'Według anonimowych kodów, przeliczone z list płac.',
    'pitReturn.col.code': 'Kod',
    'pitReturn.col.months': 'Miesiące',
    'pitReturn.col.taxable': 'Dochód do opodatkowania',
    'pitReturn.col.assessable': 'Podstawa opodatkowania',
    'pitReturn.col.tax': 'Pobrany podatek',
    'pitReturn.nonResident': 'Nierezydent',
    'pitReturn.ledgerTitle': 'Wobec księgi ({account})',
    'pitReturn.ledgerTotals': 'Pobrane w księdze: {ledger}; zadeklarowane w [{line}]: {declared}.',
    'pitReturn.col.month': 'Miesiąc płac',
    'pitReturn.col.fromRuns': 'Z list płac',
    'pitReturn.ledger.late': 'Zaksięgowane po swoim miesiącu płac',
    'pitReturn.ledger.otherQuarter': 'Zaksięgowane w tym kwartale za płace innego kwartału (pominięte)',
    'pitReturn.ledger.differences': 'Ani pobór, ani zapłata',
    'pitReturn.ledger.payments': 'Zapłaty podatku (pominięte)',
    'pitReturn.ledger.withheld': 'płace {month}, zaksięgowane {date}: {amount}',
    'pitReturn.ledger.paid': 'zapłacone {date}: {amount}',
    'pitReturn.ledger.difference': '{date}: {amount}',
    'pitReturn.issue.PIT_POSTED_LATE': 'Część poborów zaksięgowano po ich miesiącu płac: deklaracja liczy je w miesiącu płac. Księgowy potwierdza miesiąc wypłaty.',
    'pitReturn.issue.PIT_OTHER_QUARTER': 'Część zapisów z tego kwartału dotyczy płac innego kwartału, więc są pominięte.',
    'pitReturn.issue.LEDGER_DIFFERS': 'Księga różni się od list płac w niektórych miesiącach.',
    'pitReturn.choosePeriod': 'Okres',
    'pitReturn.monthsUsed': 'Miesiące z listami płac: {months}.',
    'pitReturn.monthsLeft': 'Pozostałe wklejone miesiące ({months}) nie należą do {period}, więc je pominięto.',
    'pitReturn.nothingToCheck': 'Nic tu nie wymaga sprawdzenia.',
    'pitReturn.goLedger': 'Zobacz księgę',
    'pitReturn.problem.otherMonths': 'Żaden z tych wierszy nie dotyczy {period}: są za miesiące {months}.',
    'pitReturn.problem.residency': '{code} ma inną rezydencję tutaj niż w wierszu {line}. Podaj tę samą odpowiedź w każdym wierszu.',
    'pitReturn.refused.tooLarge': 'To więcej list płac, niż Pacioli może odczytać naraz (1 MB, około 800 pracowników za cały rok). Niczego nie odczytano. Kwartały nadal działają: po wybraniu jednego wysyłane są tylko jego miesiące.',
    'pitReturn.issue.PIT_OTHER_YEAR': 'Część zapisów z tego roku dotyczy płac innego roku, więc są pominięte.',
    'pitYear.period': 'Rok od {from} do {to}, w {currency}.',
    'pitYear.monthsMissing': 'Miesiące bez list płac: {months}.',
    'pitYear.check.missing': 'Miesiące, za które nie podano list płac: {months}. Jeśli ktoś dostał wtedy wypłatę, dodaj je: bez nich to nie są dane za cały rok.',
    'pitReturn.check.missing': 'Miesiące, za które nie podano list płac: {months}. Jeśli ktoś dostał wtedy wypłatę, dodaj je: bez nich to nie są dane za cały kwartał.',
    'pitYear.check.quarters': 'To, co złożono, różni się od list płac za {quarters}. Sprawdź listy płac albo zapytaj księgowego, czy kwartał wymaga korekty.',
    'pitYear.goPayroll': 'Przejdź do list płac',
    'pitYear.goQuarters': 'Zobacz cztery kwartały',
    'pitYear.line.21': 'Osoby z odliczeniem rodzinnym',
    'pitYear.notFilled.20': 'Osoby zwolnione na podstawie umowy o unikaniu podwójnego opodatkowania: listy płac tego nie mówią, więc 0.',
    'pitYear.notFilled.25': 'Ubezpieczenia na życie i inne nieobowiązkowe od ubezpieczycieli spoza Wietnamu: listy płac ich nie zawierają, więc 0.',
    'pitYear.notFilled.26': 'Dochody zwolnione według rodzaju: listy płac tego nie mówią. Ich część wolna od podatku jest pominięta w [22]; księgowy ustala, czy coś z niej należy tutaj.',
    'pitYear.notFilled.37': 'Rozliczenie podatku w imieniu pracowników, którzy do tego upoważnią: wymaga upoważnienia każdej osoby (formularz 08/UQ-QTT-TNCN) i ponownego obliczenia jej podatku za rok. Pacioli tego nie robi: robi to księgowy.',
    'pitYear.quartersTitle': 'Cztery kwartały i to, co złożono',
    'pitYear.quartersWhat': 'Możesz wpisać podatek pobrany z każdej złożonej deklaracji, aby go porównać. Zostaje na tej stronie i nie jest zapisywany. Różnica to kwota złożona minus listy płac.',
    'pitYear.filed': 'Złożono',
    'pitYear.filedFor': 'Pobrany podatek złożony za {quarter}',
    'pitYear.filedWrong': 'To nie jest kwota w pełnych đồng.',
    'pitYear.from42': '[42] na złożonym 05/KK-TNCN',
    'pitYear.fromOld': 'Łączny pobrany podatek na formularzu sprzed lipca 2026',
    'pitYear.total': 'Rok',
    'pitYear.ledgerOther': 'Zaksięgowane w tym roku za płace innego roku (pominięte)',
    'pitYear.annexTitle': 'Pracownicy: załącznik 05-1/BK-QTT-TNCN',
    'pitYear.annexWhat': 'Rezydenci, według anonimowych kodów, przeliczeni z list płac.',
    'pitYear.nonResidents.one': '{count} nierezydenta nie ma w tym załączniku, ale jest w formularzu: podatek {tax}, w [33] i [35]. Wpisuje się go do załącznika 05-2, którego Pacioli nie przygotowuje.',
    'pitYear.nonResidents.few': '{count} nierezydentów nie ma w tym załączniku, ale są w formularzu: podatek {tax}, w [33] i [35]. Wpisuje się ich do załącznika 05-2, którego Pacioli nie przygotowuje.',
    'pitYear.nonResidents.many': '{count} nierezydentów nie ma w tym załączniku, ale są w formularzu: podatek {tax}, w [33] i [35]. Wpisuje się ich do załącznika 05-2, którego Pacioli nie przygotowuje.',
    'pitYear.nonResidents.other': '{count} nierezydentów nie ma w tym załączniku, ale są w formularzu: podatek {tax}, w [33] i [35]. Wpisuje się ich do załącznika 05-2, którego Pacioli nie przygotowuje.',
    'pitYear.nonResidentsNoTax.one': '{count} nierezydenta nie ma w tym załączniku, ale jest w formularzu; nie pobrano podatku. Wpisuje się go do załącznika 05-2, którego Pacioli nie przygotowuje.',
    'pitYear.nonResidentsNoTax.few': '{count} nierezydentów nie ma w tym załączniku, ale są w formularzu; nie pobrano podatku. Wpisuje się ich do załącznika 05-2, którego Pacioli nie przygotowuje.',
    'pitYear.nonResidentsNoTax.many': '{count} nierezydentów nie ma w tym załączniku, ale są w formularzu; nie pobrano podatku. Wpisuje się ich do załącznika 05-2, którego Pacioli nie przygotowuje.',
    'pitYear.nonResidentsNoTax.other': '{count} nierezydentów nie ma w tym załączniku, ale są w formularzu; nie pobrano podatku. Wpisuje się ich do załącznika 05-2, którego Pacioli nie przygotowuje.',
    'pitYear.totalPeople.one': '{count} pracownik',
    'pitYear.totalPeople.few': '{count} pracownicy',
    'pitYear.totalPeople.many': '{count} pracowników',
    'pitYear.totalPeople.other': '{count} pracownika',
    'pitYear.showAll': 'Pokaż wszystkie ({count})',
    'pitYear.col.12': 'Dochód do opodatkowania',
    'pitYear.col.15': 'Osoby na utrzymaniu',
    'pitYear.col.16': 'Odliczenie rodzinne',
    'pitYear.col.18': 'Ubezpieczenia',
    'pitYear.col.20': 'Podstawa opodatkowania',
    'pitYear.col.21': 'Pobrany podatek',
    'pitYear.annexNotFilledTitle': 'Co w załączniku uzupełnia księgowy',
    'pitYear.annexNotFilled.07': 'Imię i nazwisko, numer podatkowy i numer dokumentu: Pacioli ma tylko anonimowy kod. Uzupełnia je księgowy z dokumentacji płacowej.',
    'pitYear.annexNotFilled.10': 'Kto upoważnił do rozliczenia i cudzoziemcy wyjeżdżający w ciągu roku: listy płac tego nie mówią.',
    'pitYear.annexNotFilled.13': 'Dochód zwolniony na podstawie umowy międzynarodowej lub kontraktu naftowego: 0 u wszystkich, bo listy płac tego nie mówią, więc tych kolumn nie pokazano.',
    'pitYear.annexNotFilled.17': 'Odliczenia na cele dobroczynne i dobrowolną emeryturę: listy płac tego nie mówią, więc 0.',
    'pitYear.annexNotFilled.22': 'Wynik rozliczenia w imieniu osoby: część [37]–[45], którą robi księgowy.',
    'citQuarters.title': 'Zaliczki CIT kwartalnie',
    // issue 112: a household business's page.
    'household.pitStaff': 'Jeśli wypłacasz wynagrodzenia, podatek pobrany z nich ma osobną deklarację:',
    'nav.household': 'Księgi i podatki gospodarstwa',
    'household.title': 'Księgi i podatki gospodarstwa',
    'household.preview': 'Podgląd z ksiąg. Pacioli niczego nie składa: podatek poniżej jest wyliczony z ksiąg, do sprawdzenia przez Ciebie i księgowego.',
    'household.moneyIn': 'Wpływy',
    'household.moneyOut': 'Wydatki',
    'household.cashNote': 'Gotówka i bank w okresie. Przeniesienia między nimi (gotówka z kasy wpłacona do banku) nie są ani wpływem, ani wydatkiem.',
    'household.threshold': 'Przychód wobec progu 1 mld',
    'household.thresholdNoYear': 'Próg jest sprawdzony dla 2026 i 2027; Pacioli nie pokazuje progu dla tego roku.',
    'household.revenueToDate': 'Przychód w {year} do {day}: {amount}',
    'household.revenueToToday': 'Przychód w {year} do dziś ({day}): {amount}',
    'household.status.under': 'Poniżej progu',
    'household.status.near': 'Blisko progu',
    'household.status.crossed': 'Powyżej progu',
    'household.status.overAllYear': 'Powyżej progu przez cały rok',
    'household.limit': 'Próg {amount} rocznie; osiągnięto {percent}% ({basis})',
    'household.crossedOn': 'Powyżej progu od {day}.',
    'household.einvoiceRegisterBy': 'Zarejestruj się do e-faktur do {by}: 30 dni od końca {quarter}, kwartału, w którym przychód za rok przekroczył 1 mld đồng (dekret 141/2026 art. 1 ust. 2). Dni kalendarzowe: data nie przesuwa się z powodu weekendu lub święta.',
    'household.taxStatusCorrection': 'To poprawka wpisu od {day}: był błędny',
    'household.taxStatusCorrectionHelp': 'Tylko dziś, w dniu wpisania. Stary wpis zostaje, a poprawka jest zapisana z twoim uzasadnieniem. Aby zmienić metodę, zostaw to pole puste.',
    'household.taxStatusCorrectionHint': 'Jeśli wpis od {day} był dziś błędnie wprowadzony, zaznacz „To poprawka wpisu” i zapisz ponownie.',
    'household.taxStatusCorrectionTick': 'Aby go poprawić, zaznacz „To poprawka wpisu” i zapisz ponownie.',
    'household.taxStatusTakeBack': 'Cofnij „{status}” od {day}',
    'household.taxStatusTakeBackPick': 'Aby cofnąć „{status}” od {day}, wybierz inny status. Możesz to zrobić do {until}.',
    'household.taxStatusTakeBackHelp': 'Możesz to zrobić do {until}, o ile nie złożono jeszcze żadnej deklaracji za 2027 według tego wpisu. Pacioli nie wie, co złożono. Stary wpis zostaje, a cofnięcie jest zapisane z twoim uzasadnieniem.',
    'household.taxStatusTakenBack': 'Cofnięto. Od {day}: {status}. Zapisano w dzienniku działań.',
    'household.taxStatusTakeBackTick': 'Wpis od {day} już istnieje. Aby go zastąpić, zaznacz „Cofnij” powyżej i zapisz.',
    'household.priorYearOver': 'W zeszłym roku ({year}) przychód wyniósł {amount}, powyżej progu.',
    'household.taxStatus': 'Status podatkowy',
    'household.since': 'od {day}',
    'household.pdf': 'Pobierz księgę (PDF)',
    'household.bookEmpty': 'Brak przychodu w tym okresie.',
    'home.household.crossed': 'Przychód przekroczył 1 mld đồng dnia {day}: wymagane są e-faktury z kodem urzędu skarbowego.',
    'home.household.overAllYear': 'Przychód w zeszłym roku przekroczył 1 mld đồng: wymagane są e-faktury z kodem urzędu skarbowego.',
    'home.household.near': 'Przychód w tym roku to {percent}% progu 1 mld.',
    'home.household.open': 'Zobacz księgi gospodarstwa',
    'household.taxStatusUnsetOwner': 'Jeszcze nie ustawiony. Ustaw go przyciskiem Zmień.',
    'household.taxStatusUnsetOther': 'Jeszcze nie ustawiony. Właściciel ustawia go w Ustawieniach.',
    'household.taxStatusChoose': 'Ustaw status podatkowy',
    'household.taxStatusName.notSubject': 'Niepodlegające VAT ani PIT',
    'household.taxStatusName.revenuePercent': 'VAT i PIT jako % przychodu',
    'household.taxStatusName.taxableIncome': 'VAT jako % przychodu, PIT od dochodu do opodatkowania',
    'household.taxStatusNone': 'status nie wybrany',
    'household.partSpan': '{from} – {to}',
    'household.otherBooks': 'Pozostałe księgi tego statusu, za te dni (na stronie Księgi rachunkowe):',
    'household.bookNote.VN-S1a-HKD': 'Jeden wiersz na każdy dzień sprzedaży w kasie i jeden na każdy inny dokument (faktura poza kasą, polecenie księgowania). Zwrot zmniejsza przychód.',
    'household.bookNote.VN-S2a-HKD': 'Przychód według grupy branżowej wybranej dla każdego rodzaju działalności, z VAT i PIT za dni księgi (podgląd). Rodzaj bez grupy jest pod własną nazwą, bez podatku; przychód bez towaru albo z towarem bez rodzaju jest w „(chưa phân ngành nghề)”.',
    'household.bookNote.VN-S2b-HKD': 'Przychód według grupy branżowej, jak w S2a-HKD, przy każdej grupie tylko VAT: PIT liczony jest od dochodu, w S2c-HKD (Księgi rachunkowe).',
    'household.technicalNote': 'Uwagi o wzorze księgi',
    'household.notHouseholdOn': 'Dnia {date} ta firma nie była działalnością gospodarstwa domowego (jej typ: {type}), więc od tego dnia nie może mieć statusu podatkowego takiej działalności. Wybierz dzień, od którego nią jest.',
    'household.notHouseholdUntil': 'Dnia {date} ta firma nie była jeszcze działalnością gospodarstwa domowego (jej typ: {type}); jest nią od {from}. Wybierz {from} lub późniejszy dzień.',
    'household.notHousehold': 'Ta firma nie jest działalnością gospodarstwa domowego (jej typ: {type}), więc nie ma ksiąg działalności gospodarstwa domowego. Właściciel ustawia typ w Ustawieniach, na karcie typu organizacji.',
    'household.taxStatusRequired': 'Wybierz status.',
    'household.taxStatusFrom': 'Obowiązuje od',
    'household.taxStatusSave': 'Zapisz status podatkowy',
    'household.taxStatusSaved': 'Status podatkowy zapisany i odnotowany w dzienniku działań.',
    'household.revenueLines': 'Przychód w okresie',
    'household.bookNeedsStatusOwner': 'Najpierw wybierz status podatkowy: od niego zależy, którą księgę prowadzi gospodarstwo (S1a-HKD lub S2a-HKD). Do tego czasu to są wiersze przychodu z okresu.',
    'household.bookNeedsStatusOther': 'Brak statusu podatkowego. Wybiera go właściciel, a od niego zależy, którą księgę prowadzi gospodarstwo (S1a-HKD lub S2a-HKD). To są wiersze przychodu z okresu.',
    'household.bookLater': 'Pacioli nie ma tu księgi dla tego statusu: to są wiersze przychodu z okresu.',
    'household.statusChanged': 'Status podatkowy zmienił się {day}: od tego dnia {status}. Każdy status ma poniżej własną księgę, za swoje dni.',
    'householdTax.title': 'Podatek za {quarter} (podgląd)',
    'householdTax.quarter': 'Kwartał',
    'householdTax.needsStatus': 'Najpierw wybierz status podatkowy przyciskiem Zmień powyżej: od niego zależy, jaki podatek jest tu liczony.',
    'householdTax.notSubject': 'Bez VAT i PIT: za ten kwartał nic do zapłaty.',
    'householdTax.needsStatusOther': 'Brak statusu podatkowego: wybiera go właściciel w Ustawieniach, a od niego zależy, jaki podatek jest tu liczony.',
    'householdTax.nothingYet': 'Termin {date}. Nic jeszcze nie jest wyliczone: żaden rodzaj działalności nie ma grupy branżowej na rok {year}.',
    'householdTax.unchanged': 'Nic się nie zmieniło: grupy branżowe są jak były. Nic nie zapisano w dzienniku.',
    'householdTax.askedIgnored': 'Adres wskazywał {quarter}, którego nie da się pokazać; to kwartał z najbliższym terminem.',
    'householdTax.payBy': 'Do zapłaty do {date}:',
    'householdTax.vat': 'VAT',
    'householdTax.pit': 'PIT',
    'householdTax.summaryWithout': '(bez {what})',
    'householdTax.soFar': 'na razie, do {date}',
    'householdTax.noGroupOwner': 'Brak grupy branżowej na rok {year} dla {lines}, więc ich podatku nie ma w kwotach. Grupy wybiera się na każdy rok: wybierz grupę dla każdego.',
    'householdTax.noGroupOther': 'Brak grupy branżowej na rok {year} dla {lines}, więc ich podatku nie ma w kwotach. Grupy na każdy rok wybiera właściciel na tej stronie.',
    'householdTax.noLineOwner': 'Przychód {amount} ma towary bez rodzaju działalności, więc jego podatku nie ma w kwotach. Poproś agenta o nadanie tym towarom rodzaju; potem wybierz tu jego grupę.',
    'householdTax.noLineOther': 'Przychód {amount} ma towary bez rodzaju działalności, więc jego podatku nie ma w kwotach.',
    'householdTax.col.group': 'Grupa branżowa',
    'householdTax.col.revenue': 'Przychód (kwartał)',
    'householdTax.col.vat': 'VAT',
    'householdTax.col.vatSpan': 'VAT ({span})',
    'householdTax.col.pit': 'PIT',
    'householdTax.col.pitProvisional': 'PIT zaliczkowy',
    'householdTax.col.pitProvisionalSpan': 'PIT zaliczkowy ({span})',
    'householdTax.mustSwitchChange': 'Zmień status w Ustawieniach',
    'householdTax.reductionOff': '30% mniej PIT (dekret 398/2026)',
    'householdTax.reductionPayBack': 'Zwrot obniżki 30% (formularz 03)',
    'householdTax.reductionNet': 'PIT po obniżce',
    'householdTax.reductionToPay': 'PIT do zapłaty',
    'householdTax.ratesBoth': 'VAT {vat}% · PIT {pit}%',
    'householdTax.ratesVat': 'VAT {vat}%',
    'householdTax.noLineShort': 'przychodu bez rodzaju działalności',
    'householdTax.vatOf': 'VAT grupy {group}',
    'householdTax.total': 'Razem',
    'householdTax.totalWithout': 'Razem, bez {what}',
    'householdTax.allowanceWent': 'Odliczenie 1 mld (PIT) przypadło na: {list}.',
    'householdTax.choose': 'Wybierz grupy branżowe',
    'householdTax.change': 'Zmień grupy branżowe',
    'householdTax.saved': 'Grupy branżowe zapisane i odnotowane w dzienniku działań.',
    'householdTax.formTitle': 'Grupy branżowe na {year}',
    'householdTax.lastYear': 'To grupy z roku {last}. Sprawdź każdą: podatek za {year} nie jest liczony, dopóki nie zapiszesz.',
    'householdTax.covers': 'Co obejmuje każda grupa',
    'householdTax.noLines': 'Brak rodzajów działalności: towary ich nie mają. Agent nadaje każdemu towarowi rodzaj.',
    'householdTax.lineRevenue': 'Przychód w tym roku do dziś: {amount}',
    'householdTax.chooseGroup': 'Wybierz grupę',
    'householdTax.formNoLine': 'Przychód bez rodzaju działalności: {amount}. Najpierw agent nadaje tym towarom rodzaj.',
    'householdTax.allowance': 'Odliczenie 1 mld đồng (PIT)',
    'householdTax.modeLowest': 'Najniższy podatek: najpierw od najwyższej stawki PIT, za przychodem przez cały rok',
    'householdTax.modeOwn': 'Własne kwoty',
    'householdTax.prefilled': 'Wypełnione dzisiejszym podziałem dającym najniższy podatek. Zapisane kwoty nie rosną razem z przychodem.',
    'householdTax.amountFor': 'PIT {pit}%, przychód {amount}',
    'householdTax.placed': 'Rozdzielono {placed} z {limit}',
    'householdTax.amountBad': 'Kwoty w pełnych đồng, np. 600 000 000.',
    'householdTax.overLimit': 'Kwoty sumują się do więcej niż {limit}.',
    'householdTax.allowanceOne': 'Twoje grupy mają jedną stawkę PIT, więc nie ma czego wybierać: odliczenie 1 mld (PIT) odejmowane jest od przychodu w kolejności, w jakiej wpływa.',
    'householdTax.save': 'Zapisz grupy branżowe',
    'householdTax.cancel': 'Anuluj',
    'householdTax.cut.title': 'Przychód zafakturowany z obniżką VAT, {period}',
    'householdTax.cut.intro': 'Dla każdej grupy wpisz przychód, którego faktury pokazują czasową obniżkę VAT (dekret 174/2025): kwotę przed obniżką. Pacioli nie sprawdza, które sprzedaże mogą ją mieć. Zostaw puste, jeśli żadna faktura grupy jej nie pokazuje.',
    'householdTax.cut.month': 'Miesiąc',
    'householdTax.cut.late': 'Termin deklaracji za {period} minął {date}. Kwota wpisana teraz służy korekcie deklaracji: najpierw popraw faktury (dekret 174/2025 art. 1 ust. 5) i zapytaj księgowego.',
    'householdTax.cut.row': 'Przychód {amount} · VAT {full}%, z obniżką {after}%',
    'householdTax.cut.all': 'Całość',
    'householdTax.cut.allOf': 'Całość: {group}',
    'householdTax.cut.off': 'Obniżka od tych kwot: {amount}',
    'householdTax.cut.enteredBy': 'Wpisane przez: {who}. Wyczyść kwotę, aby ją wycofać.',
    'householdTax.cut.before': 'Na początku okresu {period} to gospodarstwo nie podlegało tu jeszcze VAT. Zapytaj księgowego, czy sprzedaż sprzed tej zmiany może mieć obniżkę.',
    'householdTax.cut.others': 'Zapis dotyczy tylko okresu {period}. To, co wpisano dla {others}, nie zapisze się razem z nim: zapisz każdy osobno.',
    'householdTax.cut.save': 'Zapisz kwoty',
    'householdTax.cut.saved': 'Kwoty zapisane i odnotowane w dzienniku działań.',
    'householdTax.cut.unchanged': 'Nic się nie zmieniło: kwoty są takie same. Niczego nie odnotowano.',
    'householdTax.cut.enter': 'Wpisz przychód z obniżką VAT',
    'householdTax.cut.change': 'Zmień przychód z obniżką VAT',
    'householdTax.cut.rowOff': 'Obniżka VAT (dekret 174/2025)',
    'householdTax.cut.rowNet': 'VAT po obniżce',
    // issue 112 (task vn12): the income tax by each method, side by side.
    'nav.cooperativeRevenueTax': 'Podatek spółdzielni od przychodu',
    'nav.about.cooperativeRevenueTax': 'Podgląd CIT od opodatkowanego przychodu spółdzielni.',
    'coopRevenue.title': 'CIT spółdzielni od przychodu',
    'coopRevenue.intro': 'Podgląd według art. 12 ust. 5 dekretu 320/2025. Właściciel potwierdza metodę i przypisuje przychód do działalności.',
    'coopRevenue.notCoop': 'Ta strona dotyczy wietnamskiej spółdzielni.',
    'coopRevenue.quarter': 'Kwartał',
    'coopRevenue.through': 'Dane do {date}; kwartał jeszcze trwa.',
    'coopRevenue.askedIgnored': 'Nie można pokazać {quarter}; pokazano dostępny kwartał.',
    'coopRevenue.method': 'Twoja metoda na {year} r.',
    'coopRevenue.confirmed': 'Właściciel potwierdził metodę przychodową na ten rok.',
    'coopRevenue.declined': 'Właściciel wskazał, że metoda przychodowa nie dotyczy tego roku.',
    'coopRevenue.notConfirmed': 'Metoda przychodowa nie została potwierdzona na ten rok.',
    'coopRevenue.savedBy': 'Zapisano {date} przez {name}.',
    'coopRevenue.ownerMustConfirm': 'Właściciel musi potwierdzić metodę, zanim pojawi się kwota CIT.',
    'coopRevenue.ownerMustChange': 'Tylko właściciel może potwierdzić lub zmienić ten roczny wybór.',
    'coopRevenue.confirmMethod': 'Potwierdź metodę i działalność na {year} r.',
    'coopRevenue.changeMethod': 'Sprawdź lub zmień wybory na {year} r.',
    'coopRevenue.result': 'CIT od przychodu — podgląd',
    'coopRevenue.noFigure': 'Potwierdź metodę roczną, zanim Pacioli pokaże kwotę CIT.',
    'coopRevenue.noRevenue': 'W tym kwartale nie zapisano przychodu.',
    'coopRevenue.preview': 'Tylko podgląd; nic nie jest składane ani księgowane.',
    'coopRevenue.incomplete': 'Niepełna suma wstępna — to nie jest kwota do zapłaty.',
    'coopRevenue.excluded': 'Poza tą sumą: {unsorted} do przypisania, {exempt} zgłoszone jako zwolnione oraz {financial} z konta 515 do ustalenia.',
    'coopRevenue.reviewYear': 'Sprawdź wybory na {year} r.',
    'coopRevenue.review': 'Sprawdź pozycje do przypisania',
    'coopRevenue.formTitle': 'Metoda i działalność na {year} r.',
    'coopRevenue.eligibleQuestion': 'Czy w {year} r. spółdzielnia ewidencjonuje przychód, ale nie może ustalić kosztów i dochodu z tych działań?',
    'coopRevenue.chooseAnswer': 'Wybierz odpowiedź',
    'coopRevenue.yes': 'Tak, potwierdzam ten roczny wybór metody',
    'coopRevenue.no': 'Nie, ta metoda nie ma zastosowania',
    'coopRevenue.answerRequired': 'Wybierz Tak albo Nie przed zapisaniem.',
    'coopRevenue.formIntro': 'Przypisz każdą linię działalności na ten rok. Pusta kategoria pozostaje poza sumą. Zwolnienie wymaga powodu i podstawy prawnej.',
    'coopRevenue.kindHeading': 'Działalność',
    'coopRevenue.kind.services': 'Usługi, w tym rozpoznane odsetki',
    'coopRevenue.kind.educationHealthArts': 'Usługi edukacyjne, zdrowotne lub widowiskowe',
    'coopRevenue.kind.goods': 'Produkcja lub handel towarami',
    'coopRevenue.kind.otherActivity': 'Pozostała działalność',
    'coopRevenue.rate': '{percent}%',
    'coopRevenue.toSort': 'Do przypisania',
    'coopRevenue.exemptClaim': 'Zgłoś całą linię jako zwolnioną w tym roku',
    'coopRevenue.exemptReason': 'Dlaczego jest zwolniona?',
    'coopRevenue.exemptBasis': 'Podstawa prawna zwolnienia',
    'coopRevenue.exemptNeedsReason': 'Podaj powód zgłoszonego zwolnienia.',
    'coopRevenue.exemptNeedsBasis': 'Podaj podstawę prawną zwolnienia.',
    'coopRevenue.needsItemLine': '{amount} nie ma linii działalności w pozycji. Poproś księgowego o jej dodanie przed przypisaniem tutaj.',
    'coopRevenue.financialTitle': 'Konto 515: wskaż odsetki',
    'coopRevenue.financialIntro': 'Zaznacz tylko zapisy odsetek od depozytu lub pożyczki. Pozostały przychód 515 wymaga ustalenia.',
    'coopRevenue.isInterest': 'Ten zapis to odsetki',
    'coopRevenue.saveReason': 'Powód tego rocznego wyboru',
    'coopRevenue.reasonRequired': 'Podaj powód przed zapisaniem.',
    'coopRevenue.save': 'Zapisz wybór roczny',
    'coopRevenue.cancel': 'Anuluj',
    'coopRevenue.saved': 'Zapisano. Podgląd został odświeżony.',
    'coopRevenue.savedRemaining': 'Zapisano i odświeżono podgląd; {count} pozycji nadal wymaga uwagi.',
    'coopRevenue.activities': 'Działalność opodatkowana po rocznym potwierdzeniu',
    'coopRevenue.revenue': 'Przychód opodatkowany',
    'coopRevenue.cit': 'Podgląd CIT',
    'coopRevenue.leftOut': 'Co pozostaje poza sumą',
    'coopRevenue.noneLeftOut': 'Obecne wybory nie pomijają przychodu.',
    'coopRevenue.noLine': 'Brak linii działalności',
    'coopRevenue.unknownYear': 'Nieznany rok sprzedaży',
    'coopRevenue.needsSale': 'Brakuje pierwotnej sprzedaży w księgach; poproś księgowego o jej znalezienie.',
    'coopRevenue.needsItem': 'Pozycja wymaga linii działalności przed przypisaniem tego przychodu.',
    'coopRevenue.needsKind': 'Wybierz działalność dla roku sprzedaży {year}.',
    'coopRevenue.sortYear': 'Przypisz {year} r.',
    'coopRevenue.exemptBecause': 'Zgłoszone jako zwolnione: {reason}. Podstawa: {basis}.',
    'coopRevenue.financialUnsorted': 'Przychód z 515 nie został rozpoznany jako odsetki.',
    'coopRevenue.unresolvedCounts': '{financial} nierozpoznanych zapisów 515 i {returns} zwrotów z wcześniejszych lat poza tą sumą.',
    'coopRevenue.returnWithheld': 'Zwrot sprzedaży {sale} z {year} r. poza tą sumą CIT.',
    'coopRevenue.returnWithheldUnknownYear': 'Zwrot sprzedaży {sale} poza tą sumą CIT.',
    'coopRevenue.returnReason.saleMissing': 'Brak pierwotnej sprzedaży w księgach.',
    'coopRevenue.returnReason.beforeMethod': 'Rok sprzedaży poprzedza stosowanie tej metody przychodowej.',
    'coopRevenue.returnReason.methodMissing': 'Brak potwierdzenia metody przychodowej dla roku sprzedaży.',
    'coopRevenue.returnReason.profitMethod': 'Nie potwierdzono metody przychodowej dla roku sprzedaży.',
    'coopRevenue.identifyInterest': 'Wskaż odsetki',
    'coopRevenue.profitLink': '03/TNDN: podgląd porównawczy metody dochodowej',
    'coopRevenue.profitDestination': 'Podgląd porównawczy metody dochodowej. Kwota 03/TNDN nie jest dodatkową należnością ani deklaracją dla wyboru metody przychodowej przez spółdzielnię.',
    'coopRevenue.profitSheetTitle': '03/TNDN — wyłącznie porównanie metody dochodowej',
    'coopRevenue.profitFormTitle': 'Dane metody dochodowej do porównania',
    'coopRevenue.profitSaveShow': 'Zapisz i pokaż porównanie metody dochodowej',
    'coopRevenue.profitShow': 'Pokaż porównanie metody dochodowej',
    'coopRevenue.profitSheetHelp': 'Poniższe pozycje formularza pokazują metodę dochodową jedynie do porównania. Nie są poleceniem złożenia deklaracji ani zapłaty podatku przez spółdzielnię, która wybrała metodę przychodową.',
    'coopRevenue.profitStatusChecking': 'Sprawdzanie zapisanej metody podatkowej spółdzielni przed pokazaniem 03/TNDN.',
    'coopRevenue.profitStatusFailed': 'Nie udało się odczytać zapisanej metody podatkowej. Podgląd 03/TNDN pozostaje ukryty do czasu udanego sprawdzenia.',
    'coopRevenue.profitStatusRetry': 'Spróbuj ponownie odczytać metodę',
    'coopRevenue.lawTitle': 'Skąd te stawki?',
    'coopRevenue.law': 'Art. 12 ust. 5 dekretu 320/2025: usługi i rozpoznane odsetki 5%; usługi edukacyjne, zdrowotne i widowiskowe 2%; towary 1%; pozostałe działania 2%. Przychód zgłoszony jako zwolniony na podstawie art. 4 pozostaje poza podglądem.',
    'coopRevenue.noFiling': 'Ten podgląd nie składa deklaracji, nie płaci podatku ani go nie księguje. Potwierdź metodę, zwolnienia i deklarację z wietnamskim księgowym.',
    'revenueTax.title': 'Podatek od przychodu',
    'revenueTax.intro': 'VAT i CIT liczone od sprzedaży, dla firmy w grupie podatkowej 1, 2 lub 3.',
    'revenueTax.quarter': 'Kwartał',
    'revenueTax.askedIgnored': 'Ta strona nie pokaże okresu {quarter}, więc pokazuje bieżący kwartał.',
    'revenueTax.soFar': 'Policzone do {date}; kwartał jeszcze trwa.',
    'revenueTax.group': 'Grupa podatkowa {group}',
    'revenueTax.vat': 'VAT',
    'revenueTax.cit': 'CIT',
    'revenueTax.without': 'Bez: {what}',
    'revenueTax.toSortShort': 'przychód do przypisania',
    'revenueTax.financialShort': 'przychody finansowe',
    'revenueTax.col.kind': 'Typ działalności',
    'revenueTax.col.revenue': 'Przychód',
    'revenueTax.rate': '{percent}%',
    'revenueTax.rates': 'VAT {vat}% · CIT {cit}%',
    'revenueTax.ratesNoVat': 'VAT: jeszcze bez kwoty · CIT {cit}%',
    'revenueTax.total': 'Razem',
    'revenueTax.notInFigure': 'nie policzono',
    'revenueTax.noLine': 'Towary bez rodzaju działalności',
    'revenueTax.needsLine': 'Poproś agenta o nadanie tym towarom rodzaju działalności.',
    'revenueTax.needsKind': 'Nie wybrano jeszcze typu działalności.',
    'revenueTax.saleYear': '{line}, zwrot sprzedaży z {year} r.',
    'revenueTax.saleGone': '{line}, zwrot sprzedaży, której nie ma w księgach',
    'revenueTax.needsSale': 'Stawka zależy od sprzedaży, której nie znamy. Zapytaj księgowego.',
    'revenueTax.noRevenue': 'Brak przychodu w tych dniach.',
    'revenueTax.notMicro': 'Ta strona jest dla mikroprzedsiębiorstwa (okólnik 58/2026).',
    'revenueTax.law': 'Skąd pochodzą stawki',
    'revenueTax.choose': 'Wybierz typy działalności na {year}',
    'revenueTax.change': 'Zmień typy działalności na {year}',
    'revenueTax.formTitle': 'Typy działalności na {year}',
    'revenueTax.formIntro': 'Każdy typ ma swoje stawki. Wybór zmienia podatek liczony za cały rok, także za wcześniejsze kwartały.',
    'revenueTax.covers': 'Co obejmuje każdy typ',
    'revenueTax.chooseKind': 'Wybierz typ',
    'revenueTax.lastYear': 'To typy z roku {last}. Sprawdź każdy: podatek za {year} nie jest liczony, dopóki nie zapiszesz.',
    'revenueTax.lineRevenue': 'Przychód w {year} r.: {amount}',
    'revenueTax.noLines': 'Brak rodzajów działalności: towary ich nie mają. Poproś agenta o nadanie każdemu towarowi rodzaju.',
    'revenueTax.formNoLine': 'Przychód bez rodzaju działalności: {amount}. Najpierw agent nadaje tym towarom rodzaj.',
    'revenueTax.mustChoose': 'Najpierw wybierz typ każdej działalności. Potem policzymy podatek.',
    'revenueTax.ownerChooses': 'Typy działalności wybiera właściciel firmy. Do tego czasu podatek nie jest liczony.',
    'revenueTax.allEmpty': 'Wybierz typ dla co najmniej jednej działalności.',
    'revenueTax.savedPart.one': 'Zapisano i dodano do dziennika działań. {count} działalność nie ma jeszcze typu, więc jej przychodu nie ma w podatku poniżej.',
    'revenueTax.savedPart.few': 'Zapisano i dodano do dziennika działań. {count} działalności nie mają jeszcze typu, więc ich przychodu nie ma w podatku poniżej.',
    'revenueTax.savedPart.many': 'Zapisano i dodano do dziennika działań. {count} działalności nie ma jeszcze typu, więc ich przychodu nie ma w podatku poniżej.',
    'revenueTax.savedPart.other': 'Zapisano i dodano do dziennika działań. {count} działalności nie ma jeszcze typu, więc ich przychodu nie ma w podatku poniżej.',
    'revenueTax.noFigure': 'jeszcze bez kwoty',
    'revenueTax.save': 'Zapisz typy działalności',
    'revenueTax.saved': 'Zapisane i odnotowane w dzienniku działań. Kwoty poniżej uwzględniają wybór.',
    'revenueTax.unchanged': 'Nic się nie zmieniło: te typy były już zapisane.',
    'revenueTax.fromVat': 'Zobacz VAT liczony od przychodu',
    'methods.title': 'Dwa sposoby liczenia PIT',
    'methods.intro': 'Z Twoich ksiąg, obok siebie. Pacioli nie poleca żadnego z nich. To podgląd: nic nie jest zmieniane ani składane.',
    'methods.year': 'Rok',
    'methods.yearSoFar': '{year} do dziś',
    'methods.noRates': 'Pacioli nie ma jeszcze potwierdzonych stawek na ten rok, więc nie pokazuje podatku.',
    'methods.revenueYear': 'Przychód w {year} r.: {amount}.',
    'methods.revenueSoFar': 'Przychód w {year} r. do {date}: {amount}.',
    'methods.vat': 'VAT jest taki sam w obu przypadkach: {amount}.',
    'methods.vatNone': 'VAT jest taki sam w obu przypadkach, ale części nie da się jeszcze wyliczyć.',
    'methods.under': 'Przychód w {year} r. nie przekroczył 1 miliarda, więc w obu przypadkach nie ma PIT.',
    'methods.underSoFar': 'Przychód w {year} r. nie przekroczył dotąd 1 miliarda, więc na razie w obu przypadkach nie ma PIT. To się zmieni, gdy w ciągu roku przekroczy 1 miliard.',
    'methods.unconfirmed': 'Jeden punkt przepisów nie jest potwierdzony: czy wolny od podatku 1 miliard odlicza się też przy podatku od dochodu. Według Pacioli dekret i formularz mówią, że nie. Od tego może zależeć, który sposób kosztuje mniej, a podatek od dochodu obowiązuje 2 lata. Przed wyborem zapytaj księgowego lub urząd skarbowy.',
    'methods.onRevenue': 'Podatek od przychodu',
    'methods.onIncome': 'Podatek od dochodu',
    'methods.holds': 'Po wyborze obowiązuje {years} lata z rzędu',
    'methods.notOpen': 'Niedostępny na {year} r.: przychód powyżej {limit}',
    'methods.lockedHead': 'Dostępny ponownie od {date}',
    'methods.unsureHead': 'Nie potwierdzono, czy jest dostępny na {year} r.',
    'methods.resultReduced': 'PIT po obniżce o 30%',
    'methods.result': 'PIT',
    'methods.if.noAllowance': 'jeśli 1 miliarda się nie odlicza',
    'methods.if.allowance': 'jeśli 1 miliard się odlicza',
    'methods.ifHead.noAllowance': 'Jeśli 1 miliarda się nie odlicza',
    'methods.ifHead.allowance': 'Jeśli 1 miliard się odlicza',
    'methods.noGroup': 'Brak kwoty: {lines} nie ma grupy branżowej, więc stawka nie jest znana.',
    'methods.noLine': 'Brak kwoty: {amount} przychodu nie ma rodzaju działalności przy towarze, więc stawka nie jest znana.',
    'methods.toGroups': 'Wybierz grupy branżowe',
    'methods.noCosts': 'Brak kwoty: w księgach nie ma kosztów za {year} r., więc podatek byłby od całego przychodu.',
    'methods.noCostsSoFar': 'Brak kwoty: w księgach nie ma dotąd kosztów za {year} r., więc podatek byłby od całego przychodu.',
    'methods.revenue': 'Przychód',
    'methods.taxFree': 'Kwota wolna',
    'methods.taxed': 'Do opodatkowania',
    'methods.loss': 'Poniżej zera, bez podatku',
    'methods.groupTax': 'Podatek: {group}, {percent}%',
    'methods.incomeTax': 'Podatek {percent}%',
    'methods.taxBefore': 'PIT',
    'methods.reduction': 'Obniżka 30%',
    'methods.costs': 'Koszty w księgach',
    'methods.costsNeed': 'Każdy koszt wymaga faktury lub rachunku. Pacioli nie może tego sprawdzić.',
    'methods.costsMonths': 'Brak kosztów w miesiącach: {months}. Jeśli jakichś brakuje, podatek tutaj jest zawyżony.',
    'methods.costsOutside': 'Kolejne {amount} nie jest kosztem, który prawo pozwala tu odliczyć, więc nie jest liczone.',
    'methods.revenueNeeds': 'Wymaga grupy branżowej dla każdego rodzaju sprzedaży. Koszty nic tu nie zmieniają.',
    'methods.choice.title': 'Wybór na {year} r.',
    'methods.choice.choice': 'Na {year} r. dostępne są oba sposoby.',
    'methods.choice.choiceSoFar': 'Przy przychodzie w {before} r. dotąd {revenue} na {year} r. dostępne są oba sposoby. To się zmieni, jeśli cały {before} r. przekroczy 3 miliardy.',
    'methods.choice.unsure': 'Na {year} r. dostępny jest podatek od dochodu. Nie potwierdzono, czy dostępny jest też podatek od przychodu: przychód w {before} r. to {revenue}, a Pacioli nie ma podpisanego tekstu ustawy dla przychodu od 3 do 10 miliardów. Zapytaj księgowego.',
    'methods.choice.unsureSoFar': 'Na {year} r. dostępny jest podatek od dochodu. Nie potwierdzono, czy dostępny jest też podatek od przychodu: przychód w {before} r. to dotąd {revenue}, a Pacioli nie ma podpisanego tekstu ustawy dla przychodu od 3 do 10 miliardów. Jeśli cały {before} r. przekroczy 10 miliardów, dostępny będzie tylko podatek od dochodu. Zapytaj księgowego.',
    'methods.choice.incomeOnly': 'Na {year} r. dostępny jest tylko podatek od dochodu: przychód w {before} r. to {revenue}, powyżej {limit}.',
    'methods.choice.incomeOnlySoFar': 'Na {year} r. dostępny jest tylko podatek od dochodu: przychód w {before} r. to dotąd {revenue}, powyżej {limit}.',
    'methods.choice.locked': 'Płacisz podatek od dochodu, który obowiązuje 2 lata z rzędu. Ponowny wybór jest możliwy od {date}.',
    'methods.choice.notInTable': 'Pacioli nie ma jeszcze potwierdzonych zasad na {year} r.',
    'methods.choice.how': 'Pierwsza deklaracja za {year} r., z terminem {date}, ma pole na wybrany sposób. Zapytaj urząd skarbowy, czy trzeba go zawiadomić wcześniej.',
    'methods.choice.made': 'Wybór na {year} r. został już dokonany.',
    'methods.toSettings': 'Przejdź do statusu podatkowego w Ustawieniach',
    'methods.link': 'Porównaj dwa sposoby liczenia PIT',
    // issue 138 (task vn9): the owner's money on the Household page.
    'ownerMoney.title': 'Pieniądze właściciela w {year} r.',
    'ownerMoney.soFar': 'Do tej pory, do {day}.',
    'ownerMoney.putIn': 'Wpłacone',
    'ownerMoney.takenOut': 'Wypłacone',
    'ownerMoney.kind.takenOut': 'Wypłata gotówki',
    'ownerMoney.kind.personalSpending': 'Wydatki osobiste i rodzinne',
    'ownerMoney.kind.ownerPay': 'Wynagrodzenie właściciela lub domowników',
    'ownerMoney.kind.unstated': 'Bez zapisu na jaki cel',
    'ownerMoney.notCost': 'Nic z tego nie liczy się jako koszt ani sprzedaż firmy.',
    'ownerMoney.none': 'Za {year} r. nie zapisano wpłat ani wypłat właściciela.',
    'ownerMoney.askOwner': 'Czy to Twoje prywatne pieniądze?',
    'ownerMoney.askOther': 'Czy to prywatne pieniądze właściciela?',
    'ownerMoney.unanswered': 'Bez odpowiedzi: {count}',
    'ownerMoney.costsIntro': 'Zapisane w kosztach firmy. Opisy sugerują, że mogą to być prywatne pieniądze właściciela.',
    'ownerMoney.salesIntro': 'Zapisane w sprzedaży lub innych przychodach. Opisy sugerują, że mogą to być wpłaty właściciela.',
    'ownerMoney.mine': 'Moje',
    'ownerMoney.owners': 'Właściciela',
    'ownerMoney.business': 'Firmowe',
    'ownerMoney.answerLabel': '{answer}: {entry}, {amount}',
    'ownerMoney.isOwners': 'Odpowiedź: pieniądze właściciela ({by}). Do czasu poprawienia przez agenta i zatwierdzenia liczy się tak, jak zapisano.',
    'ownerMoney.isBusiness': 'Odpowiedź: firmowe ({by}). Zostaje tak, jak zapisano.',
    'ownerMoney.undo': 'Cofnij',
    'ownerMoney.undoLabel': 'Cofnij odpowiedź: {entry}',
    'ownerMoney.correctionWaiting': 'Poprawka czeka na zatwierdzenie.',
    'ownerMoney.correctionApproved': 'Poprawka jest zatwierdzona. Agent teraz ją wprowadzi.',
    'ownerMoney.correctionOpen': 'Otwórz prośbę',
    'ownerMoney.showAll': 'Pokaż wszystkie ({count})',
    'ownerMoney.taxIfAll': 'PIT za {year} r. według ksiąg wynosi {now}. Gdyby wszystkie ({count}) dotyczyły właściciela, wyniósłby {then}. To kwota dla wszystkich łącznie, a nie podatek do zapłaty.',
    'ownerMoney.taxIfThis': 'PIT za {year} r. według ksiąg wynosi {now}. Gdyby ta pozycja dotyczyła właściciela, wyniósłby {then}. To nie jest podatek do zapłaty.',
    'ownerMoney.sameIfAll': 'PIT za {year} r. pozostaje {now}, nawet gdyby wszystkie ({count}) dotyczyły właściciela.',
    'ownerMoney.sameIfThis': 'PIT za {year} r. pozostaje {now}, nawet gdyby ta pozycja dotyczyła właściciela.',
    'ownerMoney.effectNone': 'Wpływu na PIT nie policzono: dotyczy to podatku od dochodu, w roku, dla którego Pacioli ma stawki.',
    'ownerMoney.answered': 'Odpowiedź: firmowe ({count})',
    'ownerMoney.notSaved': 'Odpowiedź nie została zapisana. {why}',
    'ownerMoney.notRead': 'Zapisano, ale nie udało się odświeżyć strony. {why}',
    'ownerMoney.said': 'Zapisano odpowiedź. {entry}: {answer}.',
    'ownerMoney.saidUndone': 'Cofnięto odpowiedź: {entry}.',
    'ownerMoney.reason': 'Odpowiedź na stronie gospodarstwa',
    'ownerMoney.fromReturn': 'Zobacz te zapisy',
    'householdReturns.title': 'Deklaracje za {year} (podgląd)',
    'householdReturns.year': 'Rok',
    'householdReturns.askedIgnored': '„{asked}” nie ma tu deklaracji, więc pokazano najbliższą do złożenia.',
    'householdReturns.noEarlyReturn': 'Okresy przed {period} nie mają własnej deklaracji: deklaracja za {period} obejmuje rok od 1 stycznia.',
    'householdReturns.dueBy': 'termin {date}',
    'householdReturns.next': 'Najbliższa',
    'householdReturns.bankMissing': 'Konta bez danych: {n}',
    'householdReturns.bankNoneShort': 'W planie kont nie ma rachunku bankowego.',
    'householdReturns.kindBank': 'Rachunek bankowy',
    'householdReturns.kindWallet': 'Portfel elektroniczny',
    'householdReturns.setBy': 'Wpisał(a) {who}, {when}',
    'householdReturns.bank.account': 'Konto (księga)',
    'householdReturns.bank.number': 'Numer',
    'householdReturns.bank.holder': 'Posiadacz',
    'householdReturns.bank.institution': 'Bank lub portfel',
    'householdReturns.bank.status': 'Status',
    'householdReturns.bank.noDetailsOwner': 'Brak danych: poproś agenta o wpisanie numeru, posiadacza i banku.',
    'householdReturns.bank.noDetails': 'Brak danych.',
    'householdReturns.taxpayer': 'Podatnik',
    'householdReturns.taxCode': 'Numer podatkowy',
    'householdReturns.notSet': 'Nie ustawiono',
    'householdReturns.setInSettings': 'Ustaw w Ustawieniach',
    'householdReturns.pitMethod': 'PIT liczony od',
    'householdReturns.pitOnRevenue': 'przychodu (procent)',
    'householdReturns.pitOnIncome': 'dochodu do opodatkowania (nie liczony tutaj)',
    'householdReturns.due': 'Termin',
    'householdReturns.tieRevenue': 'Kwoty nie zgadzają się z księgami: wiersze dają razem {rows}, a przychód wynosi {revenue}. Pokazano je tak, jak policzono.',
    'householdReturns.tiePit': 'Wiersz {row}: PIT {shown}, a ([15] − [16]) × {percent}% to {worked}.',
    'householdReturns.givenBackTitle': 'Oddane w deklaracji 01/CNKD za {period}',
    'householdReturns.toGroups': 'Wybierz grupy na karcie podatku',
    'householdReturns.toVatCut': 'Zmień kwoty na karcie podatku',
    'householdReturns.col.group': 'Grupa branżowa',
    'householdReturns.col.tknRevenue': '(2) Przychód',
    'householdReturns.zeros': '{codes}: 0 w każdym wierszu (cały przychód opodatkowany stawką grupy).',
    'householdReturns.vat': 'VAT',
    'householdReturns.pit': 'PIT',
    'householdReturns.notCovered': 'Czego Pacioli nie liczy',
    'householdReturns.reductionTitle': '30% mniej PIT (dekret 398/2026, formularz 01)',
    'householdReturns.payBackTitle': 'Zwrot obniżki 30% (dekret 398/2026, formularz 03)',
    'householdReturns.reductionAmount': 'Obniżka',
    'householdReturns.payBack': 'Do zwrotu',
    'householdReturns.pitAfter': 'PIT do zapłaty',
    'householdReturns.cutTitle': 'Obniżka VAT (dekret 174/2025, formularz 01): podgląd, nie deklaracja',
    'householdReturns.cutList': 'Formularz składa się z deklaracją i wymaga nazwy każdego towaru lub usługi. Pacioli zna tylko grupy branżowe, więc wypisz je samodzielnie.',
    'householdReturns.cutRevenue': '(3) Przychód',
    'householdReturns.cutPercent': '(4) VAT %',
    'householdReturns.cutAfter': '(5) % po obniżce',
    'householdReturns.cutAmount': '(6) Obniżka VAT',
    'householdReturns.cutTotal': 'Razem [07], [08]',
    'householdReturns.qtt.line': 'Kod i pozycja',
    'householdReturns.qtt.amount': 'Kwota (đồng)',
    'householdReturns.qtt.reductionTitle': '30% mniej od [13] (dekret 398/2026)',
    'householdReturns.qtt.stillDue': 'Pozostaje do zapłaty',
    'householdReturns.qtt.overpaid': 'Nadpłata',
    'householdReturns.qtt.sectionB': 'B. Zapasy w roku ({n} pozycji)',
    'householdReturns.qtt.noStock': 'Brak zapasów w roku.',
    'householdReturns.qtt.noStockLedger': 'Księga magazynowa nie ma pozycji, ale konta zapasów mają saldo {amount} na {date}: towary zapisane poleceniami księgowania nie są wymienione.',
    'householdReturns.qtt.bTotal': 'Razem',
    'householdReturns.qtt.tieRevenue': '[09] {shown} nie zgadza się z przychodem roku w księgach, {worked}.',
    'householdReturns.qtt.tieLine4': '[13] {shown} nie zgadza się z wierszem 4 S2c-HKD, {worked}.',
    'householdReturns.qtt.tieNoLine4': '[13] {shown}, ale S2c-HKD nie ma wiersza 4 za rok.',
    'householdReturns.qtt.tieStock': 'Część B: otwarcie + przyjęcia − wydania = {shown}, ale zapas końcowy to {worked}.',
    'householdReturns.qtt.tieBook': 'S2c-HKD nie zgadza się z księgą główną: otwórz księgę, aby zobaczyć gdzie.',
    'citQuarters.show': 'Pokaż kwartały',
    'citQuarters.estimate': 'Szacowany CIT za rok',
    'citQuarters.estimateHelp': 'Opcjonalnie, w pełnych đồng. Księgi go nie znają: z nim (lub z podatkiem według rozliczenia) kwartały są porównywane z 80% tej kwoty.',
    'citQuarters.finalised': 'CIT za rok według rozliczenia',
    'citQuarters.finalisedHelp': 'Podatek za rok z 03/TNDN, pozycja [E] (Raporty → Zeznanie CIT): 80% liczy się wtedy od tej kwoty. Zostaw puste, dopóki zeznanie nie będzie ostateczne.',
    'citQuarters.priorYearField': 'Podatek z wcześniejszego roku zaksięgowany w Q1',
    'citQuarters.priorYearHelp': 'Niedopłata z rozliczenia wcześniejszego roku, ujęta na 3334 w Q1: to nie jest zaliczka za ten rok. Kwota zapisana na stronie zeznania CIT pojawia się tutaj. Zostaw puste, jeśli jej nie ma, albo wpisz 0, aby pominąć ją w tym widoku.',
    'citQuarters.problem.year': 'Wybierz rok od 2026.',
    'citQuarters.problem.amount': 'Kwota w pełnych đồng, 0 lub więcej.',
    'citQuarters.problem.priorAboveQ1': 'Więcej niż ujęto na 3334 w Q1: podatek z wcześniejszego roku jest częścią kwoty Q1.',
    'citQuarters.problem.savedPriorAboveQ1': 'Kwota zapisana na stronie zeznania CIT jest wyższa niż kwota ujęta na 3334 w Q1. Zmień ją tam albo podaj tu inną kwotę (0, jeśli jej nie ma) dla tego widoku.',
    'citQuarters.problem.savedPriorAboveQ1NotOwner': 'Kwota zapisana przez właściciela na stronie zeznania CIT jest wyższa niż kwota ujęta na 3334 w Q1. Podaj tu inną kwotę (0, jeśli jej nie ma) dla tego widoku.',
    'citQuarters.refused.notVietnam': 'To jest dla firmy w Wietnamie prowadzącej księgi w VND.',
    'citQuarters.heading': 'Zaliczki na podatek dochodowy od osób prawnych, {year}',
    'citQuarters.what': 'Ile każdy kwartał ujął na 3334 i ile za niego zapłacono, w {currency}. Nie ma deklaracji kwartalnej: podatek płaci się kwartalnie i rozlicza za rok.',
    'citQuarters.deadline': 'Kwartały zakończone przed lipcem 2026 nie mają tu terminu: Pacioli nie zna przepisu, który ich dotyczył. Zapytaj księgowego.',
    'citQuarters.col.quarter': 'Kwartał',
    'citQuarters.col.setAside': 'Ujęte',
    'citQuarters.col.paid': 'Zapłacone',
    'citQuarters.col.unpaid': 'Do zapłaty',
    'citQuarters.ofWhichPriorYear': 'w tym z wcześniejszego roku: {amount}',
    'citQuarters.ofWhichAfter': 'w tym po 31 grudnia: {amount}',
    'citQuarters.opening': 'Do zapłaty na 1 stycznia, z wcześniejszego roku: {amount}; zapłacone najpierw: {paid}.',
    'citQuarters.priorYear': 'Podatek z wcześniejszego roku zaksięgowany w Q1: {amount}; zapłacone {paid}, jeszcze nie {unpaid}. Pominięty w 80%.',
    'citQuarters.perQuarter': 'Brak stałej części na kwartał: kwota każdego kwartału wynika z jego wyników (okólnik 89/2026 art. 21.3(b)).',
    'citQuarters.yearTitle': 'Rok',
    'citQuarters.setAside': 'Ujęte w roku',
    'citQuarters.paid': 'Zapłacone za rok',
    'citQuarters.ahead': 'Zapłacone z góry',
    'citQuarters.percent': '{percent}%',
    'citQuarters.ofEstimate': '{percent} szacunku',
    'citQuarters.ofFinalised': '{percent} podatku z rozliczenia',
    'citQuarters.shareOfEstimate': 'Wymagane: {percent}% szacunku, {amount}',
    'citQuarters.shareOfFinalised': 'Wymagane: {percent}% podatku z rozliczenia, {amount}',
    'citQuarters.meets': 'Osiągnięte',
    'citQuarters.short': 'Nieosiągnięte',
    'citQuarters.shareWhy': 'Wpłaty za cztery kwartały muszą do ostatniego dnia terminu czwartego kwartału osiągnąć 80% ostatecznego podatku za rok. Od brakującej kwoty naliczane są odsetki od następnego dnia aż do zapłaty (dekret 252/2026, art. 24 ust. 3). Przed rozliczeniem rocznym porównuje się je z szacunkiem.',
    'citQuarters.notMeasured': '80% nie jest mierzone: podaj szacowany CIT za rok lub podatek według rozliczenia, by to sprawdzić.',
    'citQuarters.priorYearCaveat': 'Kwota Q1 może zawierać podatek z wcześniejszego roku (niedopłatę z rozliczenia zwykle księguje się w Q1). To nie jest zaliczka za ten rok, a jej zapłata liczyłaby się tu do 80% tego roku. Jeśli jest, podaj ją powyżej.',
    'citQuarters.ledgerTitle': 'Wobec księgi ({account})',
    'citQuarters.ledgerCheck': 'Otwarcie {opening} + ujęte {setAside} − zapłacone w roku {paid} = zamknięcie {closing}.',
    'citQuarters.ledger.entriesTitle': 'Ujęte',
    'citQuarters.ledger.paymentsTitle': 'Zapłaty',
    'citQuarters.ledger.differencesTitle': 'Ani ujęcie, ani zapłata (pominięte)',
    'citQuarters.ledger.setAside': 'Q{quarter}, {date}: {amount}',
    'citQuarters.ledger.reduced': 'Q{quarter}, {date}: mniej o {amount}',
    'citQuarters.ledger.paid': 'zapłacone {date}: {amount} ({settles})',
    'citQuarters.ledger.paidAfter': 'zapłacone {date}, po 31 grudnia: {amount} ({settles})',
    'citQuarters.ledger.difference': '{date}: {amount}',
    'citQuarters.settles.opening': 'otwarcie',
    'citQuarters.settles.priorYearInQ1': 'wcześniejszy rok',
    'citQuarters.settles.Q1': 'Q1',
    'citQuarters.settles.Q2': 'Q2',
    'citQuarters.settles.Q3': 'Q3',
    'citQuarters.settles.Q4': 'Q4',
    'citQuarters.settles.ahead': 'z góry',
    'citQuarters.settles.restOfYear': 'reszta za rok',
    'citQuarters.settles.notThisYear': 'nie za ten rok',
    'citQuarters.finalisation': 'Rozliczenie roczne, 03/TNDN, ma własną stronę:',
    'citQuarters.issue.shortEstimate': 'Zapłacono do {date}: {paid}. To mniej niż 80% szacowanego podatku ({required}), brakuje {shortfall}. Przepis dotyczy podatku ostatecznego.',
    'citQuarters.issue.shortFinalised': 'Zapłacono do {date}: {paid}. To mniej niż 80% ostatecznego podatku ({required}), brakuje {shortfall}.',
    'citQuarters.issue.openEstimate': 'Zapłacono dotąd: {paid}. Aby osiągnąć 80% szacowanego podatku ({required}), trzeba dopłacić {shortfall} do {date}. Przepis dotyczy podatku ostatecznego.',
    'citQuarters.issue.openFinalised': 'Zapłacono dotąd: {paid}. Aby osiągnąć 80% ostatecznego podatku ({required}), trzeba dopłacić {shortfall} do {date}.',
    'citQuarters.issue.paidSince': 'Zapłacono później: {late}. Nadal brakuje: {still}.',
    'citQuarters.issue.paidAll': 'Zapłacono później: {late}. Niczego już nie brakuje; odsetki mogły narosnąć do dnia zapłaty.',
    'citQuarters.issue.paidSetAside': 'Zapłacono później na poczet kwot ujętych w {year}: {late}.',
    'citQuarters.issue.otherPaid': 'W {next} zapłacono jeszcze {other} tego podatku. Jeśli część dotyczyła reszty podatku za {year}, ujętej w {next}, nie jest tu liczona, więc nie wiadomo, ile jeszcze brakuje. Aby ją policzyć, podaj ten podatek jako podatek z wcześniejszego roku w zeznaniu CIT za {next}.',
    'citQuarters.issue.interest': 'Odsetki od tej kwoty biegną od następnego dnia aż do zapłaty.',
    'citQuarters.reachedLate': 'Osiągnięto po terminie',
    'citQuarters.payBy': 'Zapłać do {date}',
    'citQuarters.payHoliday': 'Zapłać w pierwszym dniu roboczym po 30 kwietnia i 1 maja {year}',
    'taxDue.both': 'Termin złożenia formularza i zapłaty ewentualnego podatku to {date}.',
    'taxDue.was': 'Termin złożenia formularza i zapłaty ewentualnego podatku minął {date}.',
    'taxDue.holiday': 'Termin złożenia formularza i zapłaty ewentualnego podatku to pierwszy dzień roboczy po świętach 30 kwietnia i 1 maja {year}.',
    'taxDue.note': 'Weekendy są już pominięte. Tết lub inne święto przesuwa termin na następny dzień roboczy.',
    'citQuarters.issue.CIT_Q1_MAY_INCLUDE_PRIOR_YEAR': 'Kwota Q1 może zawierać podatek z wcześniejszego roku: jeśli tak, podaj go powyżej, aby pominąć go w 80%.',
    'citQuarters.issue.LEDGER_DIFFERS': 'Część zapisów na 3334 to ani ujęty podatek, ani zapłata: kwartały je pomijają.',
    'citQuarters.issue.exemptionCheck': 'Księgi nie pokazują przychodów ani wyniku za {prior}. Jeśli spółka powstała w {year}, Dekret 141/2026 art. 2 pkt c bierze pod uwagę jej przewidywane przychody: najwyżej 1 mld đồng w roku zwalnia ją z CIT, chyba że jest spółką zależną lub powiązaną przedsiębiorstwa, które tego warunku nie spełnia. Podatek nie jest tu zmieniany.',
    'citQuarters.issue.priorTt132': '{prior} należy do roku obrotowego rozpoczętego przed 1 lipca 2026, nadal według okólnika 132. Pacioli nie prowadzi dla niego B02-DNSN, więc przychody za {prior} nie są tu odczytywane: weź je ze sprawozdań złożonych za {prior}, aby sprawdzić zwolnienie za {year} (najwyżej 1 mld đồng, dekret 141/2026). Żadne zwolnienie nie jest stosowane.',
    'citQuarters.issue.mayBeExempt': 'Przychody ogółem za {prior} w księgach to {total}, najwyżej 1 mld đồng: według Dekretu 141/2026 art. 2 dochód spółki za {year} może być zwolniony z CIT, chyba że jest spółką zależną lub powiązaną przedsiębiorstwa, które tego warunku nie spełnia (wiesz to tylko Ty). Podatek nie jest tu zmieniany: potwierdź to z księgowym.',
    'citReturn.title': 'Roczne zeznanie CIT (03/TNDN)',
    'citReturn.period': 'Od {from} do {to}, w {currency}.',
    'citReturn.notOver': 'Rok jeszcze trwa: to dane z ksiąg do dziś.',
    'citReturn.from.A1': 'Z wiersza {line} {form} (zysk przed opodatkowaniem).',
    'citReturn.from.G1': 'Nadpłata na 3334 na 1 stycznia.',
    'citReturn.b4.none': 'Nie wskazano kont: 0. Zaznacz powyżej konta kosztów, których nie odlicza się.',
    'citReturn.b4.cash': 'Pacioli nie sprawdza zakupów za co najmniej 5 milionów đồngów opłaconych gotówką. Mogą nie być kosztem podatkowym (dekret 320/2025, art. 9 ust. 1, zmieniony dekretem 441/2026). Zapytaj księgowego.',
    'citReturn.c2.fund': 'Dochód przekazany na fundusz niepodzielny jest zwolniony z podatku (dekret 320/2025, art. 4 ust. 12). Pacioli nie wpisuje tej kwoty. Zapytaj księgowego.',
    'citReturn.b4.accounts': '(konta {list})',
    'citReturn.b4.already': '{list} policzone już pod wcześniejszym kontem: raz w [B4].',
    'citReturn.g2.window': 'Zapłacone za ten rok od {from} do {to} (uwaga 3 do wzoru).',
    'citReturn.g2.none': 'Brak płatności za ten rok w tym czasie.',
    'citReturn.stated': 'Podana przez Ciebie stawka',
    'citReturn.result.payable': 'Do zapłaty za {year}: {amount}',
    'citReturn.result.overpaid': 'Nadpłata za {year}: {amount}',
    'citReturn.result.settled': 'Za {year} nie ma nic do zapłaty: podatek zapłacono.',
    'citReturn.loss': 'Strata w tym roku: {amount}, bez podatku ([C4] wynosi 0). Stratę przenosi się na kolejne lata w załączniku 03-2.',
    'citReturn.source': 'Wiersze i wzory z formularza 03/TNDN okólnika 89/2026/TT-BTC; stawki z art. 11 dekretu 320/2025.',
    'citReturn.provisionalTitle': '80% zapłacone w ciągu roku',
    'citReturn.provisional.meets': 'Zaliczki sięgają {percent} podatku ({amount}).',
    'citReturn.provisional.short': 'Zaliczki nie sięgają {percent} podatku ({amount}).',
    'citReturn.appendicesTitle': 'Załączniki (niewypełnione)',
    'citReturn.appendicesWhy': 'Księgi ich nie zawierają: księgowy przygotowuje te, które dotyczą firmy.',
    'citReturn.appendix.03-2': '03-2/TNDN: przeniesienie strat',
    'citReturn.appendix.03-3': '03-3A, 03-3C, 03-3D/TNDN: ulgi podatkowe',
    'citReturn.appendix.03-4': '03-4/TNDN: podatek zapłacony za granicą',
    'citReturn.appendix.03-5': '03-5/TNDN: zbycie nieruchomości',
    'citReturn.appendix.03-6': '03-6/TNDN: fundusz nauki i technologii',
    'citReturn.appendix.03-8': '03-8, 03-8A, 03-8B, 03-8C/TNDN: podział podatku między prowincje',
    'citReturn.appendix.03-9': '03-9/TNDN: zaliczki od nieruchomości sprzedawanych etapami',
    'citReturn.why.adjustments': 'Korekty podatkowe, których księgi nie oznaczają: wypełnia je księgowy.',
    'citReturn.why.relatedParties': 'Transakcje z podmiotami powiązanymi (ceny i odsetki): nie ma ich w księgach.',
    'citReturn.why.abroad': 'Podatek zapłacony za granicą (załącznik 03-4): nie ma go w księgach.',
    'citReturn.why.losses': 'Straty z lat ubiegłych (załącznik 03-2): z wcześniejszych zeznań, nie z ksiąg.',
    'citReturn.why.fund': 'Fundusz nauki i technologii (załącznik 03-6).',
    'citReturn.why.incentives': 'Ulgi podatkowe (załączniki 03-3A, 03-3C, 03-3D).',
    'citReturn.why.treaties': 'Zwolnienia na podstawie umów o unikaniu podwójnego opodatkowania.',
    'citReturn.why.realEstate': 'Zbycie nieruchomości (załączniki 03-5, 03-9): księgi ich nie wyodrębniają; cały dochód jest w [B14].',
    'citReturn.issue.rate.lower': 'Łączne przychody za {prior} wyniosły {total} (sprzedaż, przychody finansowe i pozostałe), więc może obowiązywać stawka {rate}%.',
    'citReturn.issue.rate.differs': 'Podano {given}%, ale łączne przychody za {prior} wyniosły {total} (sprzedaż, przychody finansowe i pozostałe), co wskazuje na {rate}%.',
    'citReturn.issue.rate.differsSoFar': 'Podano {given}%, ale księgi pokazują już przychody {total} w {months} z 12 miesięcy {prior}, co wskazuje na co najmniej {rate}%.',
    'citReturn.issue.rate.nothingBooked': 'Księgi nie pokazują nic za {prior}, więc Pacioli nie może stwierdzić, czy obowiązuje 15% lub 17%. Spółka założona w {year} bierze pod uwagę przychody z {year}: najwyżej 3 mld đồng dla 15%, najwyżej 50 mld dla 17%.',
    'citReturn.issue.rate.someMonths': 'Księgi mają zapisy tylko w {months} z 12 miesięcy {prior} (przychody {total}), więc Pacioli nie może stwierdzić, czy obowiązuje 15% lub 17%. Spółka, która zaczęła działać w {prior}, dzieli przychody tego roku przez liczbę miesięcy działalności i mnoży przez 12. Miesiąc założenia, przekształcenia, połączenia lub podziału liczy się jako pełny (art. 11 ust. 4 lit. a).',
    'citReturn.issue.rate.leftOut': 'Przychody za {prior} nie obejmują różnic kursowych, które nie mają jeszcze kwoty w VND, więc Pacioli nie może stwierdzić, czy obowiązuje 15% lub 17%.',
    'citReturn.issue.rate.tt132': '{prior} należy do roku obrotowego nadal według okólnika 132, dla którego Pacioli nie prowadzi B02-DNSN, więc nie może stwierdzić, czy obowiązuje 15% lub 17%: weź przychody za {prior} ze sprawozdań złożonych za ten rok.',
    'citReturn.issue.rate.atGeneral': 'Podatek liczono tu według stawki podstawowej 20%; podaj stawkę powyżej, gdy potwierdzi ją księgowy.',
    'citReturn.issue.rate.atGiven': 'Podatek liczono tu według podanej stawki {given}%: sprawdź ją przed złożeniem zeznania.',
    'citReturn.issue.rate.related': 'W {year} oznaczono podmiot powiązany. Stawki 15% i 17% nie dotyczą spółki zależnej ani powiązanej, chyba że przedsiębiorstwo, z którym jest powiązana, samo mieści się w tych limitach. Czy się mieści? Księgi tego nie mówią. Jeśli nie, stawka wynosi 20%. Żadna kwota nie jest tu zmieniana.',
    'citReturn.issue.rate.cooperative': 'Stawki 15% i 17% przysługują spółdzielni na tych samych zasadach co spółce (dekret 320/2025, art. 2 ust. 1 lit. d i art. 11). Jeśli działa ona w rolnictwie, leśnictwie, rybołówstwie lub produkcji soli, może zapłacić mniej. Dochód z upraw, hodowli i przetwórstwa płodów oraz z soli może być zwolniony (art. 4 ust. 1); na obszarze o trudnych warunkach zwolniony może być cały jej dochód (art. 4 ust. 2); gdzie indziej reszta może być opodatkowana stawką 10% (art. 19 ust. 2 lit. d). Księgi nie mówią, co ma zastosowanie: zapytaj księgowego. Żadna kwota nie jest tu zmieniana.',
    'citReturn.issue.paidLate': 'Zapłacone za {year} po {date}, więc nie w [G2] (uwaga 3 do wzoru):',
    'citReturn.rate': 'Stawka CIT (%)',
    'citReturn.rateHelp': 'Zostaw puste dla stawki podstawowej 20%. Według łącznych przychodów z poprzedniego roku: 15% do 3 mld đồng, 17% powyżej tej kwoty i do 50 mld. Podaj ją dopiero, gdy potwierdzi ją księgowy.',
    'citReturn.accounts': 'Konta kosztów niestanowiących kosztów uzyskania przychodu ([B4])',
    'citReturn.accountsHelp': 'Zaznacz te, których kwot z roku nie odlicza się, np. kary. Konto obejmuje swoje podkonta. Plan kont sam niczego nie oznacza.',
    'citReturn.accountsNone': 'Plan kont nie ma kont kosztów z numerem.',
    'citReturn.accountsUnread': 'Nie udało się odczytać planu kont, więc nie można tu zaznaczyć kont.',
    'citReturn.accountsOther': 'Wskazane też, spoza listy: {list}.',
    'citReturn.leaveOut': 'Pomiń {list}',
    'citReturn.interest.interestAccounts': 'Konta z odsetkami od pożyczek',
    'citReturn.interest.interestAccountsHelp': 'Zaznacz konta kosztów finansowych (635), na których są odsetki od pożyczek. Konto obejmuje swoje subkonta.',
    'citReturn.interest.interestIncomeAccounts': 'Konta z odsetkami od lokat i udzielonych pożyczek',
    'citReturn.interest.interestIncomeAccountsHelp': 'Zaznacz konta przychodów finansowych (515), na których są odsetki od lokat i udzielonych pożyczek: odejmuje się je od kosztów odsetek. Pomiń zyski kursowe i dywidendy. Bez zaznaczenia nic nie jest odejmowane.',
    'citReturn.interest.singleInterestAccounts': 'Konto {code} nie ma subkont. Pacioli pomija straty kursowe, które sam zaksięgował przy płatnościach, przelewach i przeszacowaniu. Wszystko inne na tym koncie się liczy, także straty kursowe wpisane ręcznie: jeśli część z tego to nie odsetki od pożyczek, poproś księgowego o kwotę samych odsetek.',
    'citReturn.interest.singleInterestIncomeAccounts': 'Konto {code} nie ma subkont. Pacioli pomija zyski kursowe, które sam zaksięgował przy płatnościach, przelewach i przeszacowaniu. Wszystko inne na tym koncie się liczy, także dywidendy i zyski kursowe wpisane ręcznie: jeśli część z tego to nie odsetki, poproś księgowego o kwotę samych odsetek.',
    'citReturn.interest.noAccountInterestAccounts': 'Plan kont nie ma konta 635, więc nie ma kosztów odsetek do ograniczenia.',
    'citReturn.interest.noAccountInterestIncomeAccounts': 'Plan kont nie ma konta 515, więc nic nie jest odejmowane od kosztów odsetek.',
    'citReturn.priorYearHelp': 'Niedopłata z rozliczenia wcześniejszego roku, ujęta na 3334 w Q1: nie wchodzi do [G2]. Zostaw puste, jeśli jej nie ma.',
    'citReturn.show': 'Pokaż zeznanie',
    'citReturn.saveAndShow': 'Zapisz i pokaż zeznanie',
    'citReturn.choices.tagSaved': 'Zapisane',
    'citReturn.choices.tagLink': 'Z linku (niezapisane)',
    'citReturn.choices.tagEdited': 'Zmienione, jeszcze niezapisane',
    'citReturn.choices.fromLink': 'Ten widok korzysta z wyborów z linku: {list}. Zapisane wybory się nie zmieniły.',
    'citReturn.choices.useSaved': 'Użyj zapisanych wyborów',
    'citReturn.choices.notOwner': 'Tylko właściciel zapisuje te wybory. Twoje zmiany dotyczą tylko tego widoku.',
    'citReturn.choices.saveFailed': 'Wyborów nie zapisano: {why} Zeznanie poniżej używa ich tylko w tym widoku.',
    'citReturn.choices.saved': 'Zapisano. Zeznanie, jego wydruk i plik CSV używają tych wyborów, dopóki ich nie zmienisz.',
    'citReturn.choices.reason': 'Zapisano na stronie zeznania CIT',
    'citReturn.choices.name.nonDeductibleAccounts': 'konta kosztów niestanowiących kosztów podatkowych',
    'citReturn.choices.name.interestAccounts': 'konta odsetek od pożyczek',
    'citReturn.choices.name.interestIncomeAccounts': 'konta przychodów z odsetek',
    'citReturn.choices.name.rate': 'stawka',
    'citReturn.choices.name.priorYearInQ1': 'podatek z poprzedniego roku w 1. kwartale',
    'citReturn.problem.rate': 'Procent większy od 0 i nie większy niż 50, np. 15 lub 17.',
    'citReturn.problem.accounts': 'Numer konta nie zawiera przecinka.',
    'citReturn.problem.accountMissing': 'Konta {code} nie ma w planie kont firmy.',
    'citReturn.problem.accountNotExpense': '{code} nie jest kontem kosztów.',
    'citReturn.problem.notUnder635': '{code} nie należy do konta 635. Zaznacz konta 635 z odsetkami od pożyczek.',
    'citReturn.problem.notUnder515': '{code} nie należy do konta 515. Zaznacz konta 515 z odsetkami od lokat i pożyczek.',
    'citReturn.cap.title': 'Limit kosztów odsetek (rozporządzenie 255/2026, art. 16 ust. 3)',
    'citReturn.cap.why': 'Pokazane, bo w tym roku spółka miała podmiot powiązany. Limit dotyczy spółki z transakcjami z podmiotami powiązanymi: jeśli w roku nie było żadnej, nie ma zastosowania.',
    'citReturn.cap.help': 'Nie dotyczy instytucji kredytowych i ubezpieczycieli, a także pożyczek ODA, preferencyjnych pożyczek zaciągniętych przez rząd za granicą i udzielanych dalej przedsiębiorstwom oraz pożyczek na krajowe programy docelowe i państwowe projekty socjalne (np. mieszkania dla przesiedlonych, pracowników, studentów i mieszkania socjalne).',
    'citReturn.cap.prompt': 'Zaznacz powyżej konta z odsetkami od pożyczek, aby zobaczyć limit.',
    'citReturn.cap.row.profit': 'Zysk netto z działalności gospodarczej',
    'citReturn.cap.row.interestAccountsTotal': 'Na zaznaczonych kontach 635',
    'citReturn.cap.row.exchangeLosses': 'minus straty kursowe zaksięgowane przez Pacioli',
    'citReturn.cap.row.interestIncomeAccountsTotal': 'Na zaznaczonych kontach 515',
    'citReturn.cap.row.exchangeGains': 'minus zyski kursowe zaksięgowane przez Pacioli',
    'citReturn.cap.row.interestExpense': 'Koszty odsetek',
    'citReturn.cap.row.interestIncome': 'minus odsetki od lokat i udzielonych pożyczek',
    'citReturn.cap.row.netInterest': 'Koszty odsetek netto',
    'citReturn.cap.row.depreciation': 'Amortyzacja',
    'citReturn.cap.row.base': 'Podstawa: zysk + koszty odsetek netto + amortyzacja',
    'citReturn.cap.row.cap': 'Limit: 30% podstawy',
    'citReturn.cap.row.over': 'Ponad limit',
    'citReturn.cap.incomeNone': 'Nic nie zaznaczono: nic nie jest odejmowane.',
    'citReturn.cap.over': 'Zgodnie z prawem {over} ponad limit nie podlega odliczeniu w tym roku; można je przenosić przez maksymalnie 5 lat. Formularz powyżej nadal je odlicza: gdzie wpisać tę kwotę w 03/TNDN, zdecyduje Twój księgowy.',
    'citReturn.cap.baseZero': 'Podstawa wynosi 0 lub mniej, więc limit wynosi 0. Zapytaj księgowego, jak stosuje się art. 16 ust. 3.',
    'citReturn.cap.within': 'Koszty odsetek netto w tym roku mieszczą się w limicie.',
    'citReturn.cap.exchangeLeftOut.one': 'Różnice kursowe zaksięgowane przez Pacioli przy płatnościach, przelewach i przeszacowaniu ({count} zapis: {list}) są pominięte: to nie są odsetki. Różnica na pożyczce w walucie obcej może się liczyć jako odsetki: zapytaj księgowego.',
    'citReturn.cap.exchangeLeftOut.few': 'Różnice kursowe zaksięgowane przez Pacioli przy płatnościach, przelewach i przeszacowaniu ({count} zapisy: {list}) są pominięte: to nie są odsetki. Różnica na pożyczce w walucie obcej może się liczyć jako odsetki: zapytaj księgowego.',
    'citReturn.cap.exchangeLeftOut.many': 'Różnice kursowe zaksięgowane przez Pacioli przy płatnościach, przelewach i przeszacowaniu ({count} zapisów: {list}) są pominięte: to nie są odsetki. Różnica na pożyczce w walucie obcej może się liczyć jako odsetki: zapytaj księgowego.',
    'citReturn.cap.exchangeLeftOut.other': 'Różnice kursowe zaksięgowane przez Pacioli przy płatnościach, przelewach i przeszacowaniu ({count} zapisu: {list}) są pominięte: to nie są odsetki. Różnica na pożyczce w walucie obcej może się liczyć jako odsetki: zapytaj księgowego.',
    'citReturn.refused.formNotVerified': 'Rok {year} jest przed 2026: jego zeznanie używa wcześniejszego wzoru, którego Pacioli nie sprawdził, więc nie ma tu dla niego 03/TNDN.',
    'citReturn.chooseYear': 'Wybierz rok od {first}',
    'citReturn.ticked': 'Zaznaczone: {codes}',
    'citReturn.tickedNone': 'Nic nie zaznaczono',
    'citReturn.refused.calendarYearOnly': 'Rok obrotowy firmy nie zaczyna się 1 stycznia: 03/TNDN odczytuje tu tylko lata kalendarzowe.',
    'citReturn.refused.tt132Year': 'Dla mikroprzedsiębiorstwa rok {year} nadal podlega okólnikowi 132: jego rok obrotowy zaczął się przed 1 lipca 2026. Pacioli nie prowadzi sprawozdań według okólnika 132, więc nie ma tu 03/TNDN za {year}. Od następnego roku dane pochodzą z B02-DNSN spółki.',
    'citReturn.refused.typeChanged': 'Spółka stała się mikroprzedsiębiorstwem w ciągu {year}, więc księgi za ten rok są częściowo według innego okólnika. Nie ma tu 03/TNDN za {year}: przygotowuje go księgowy spółki.',
    'citReturn.refused.noTaxGroup': 'Nie ustawiono grupy podatkowej na cały {year}. Ustaw grupę podatkową spółki od 1 stycznia {year} w Ustawieniach, a zeznanie się do niej dostosuje.',
    'citReturn.refused.noTaxGroupByOwner': 'Nie ustawiono grupy podatkowej na cały {year}. Grupę podatkową spółki od 1 stycznia {year} ustawia właściciel w Ustawieniach, a zeznanie się do niej dostosuje.',
    'citReturn.refused.taxGroupChanged': 'Przez część {year} spółka płaciła podatek dochodowy jako % przychodu (grupa 1 lub 3), więc 03/TNDN nie obejmuje całego roku. Nie ma tu zeznania za {year}: przygotowuje je księgowy spółki.',
    'citReturn.refused.citOnRevenue': 'W swojej grupie podatkowej spółka płaci podatek dochodowy jako % przychodu, a nie od dochodu do opodatkowania, więc 03/TNDN nie ma zastosowania. Nie wiadomo jeszcze, jakie zeznanie składa (pytanie do księgowego). Jej podatek od przychodu jest na stronie Podatek od przychodu.',
    'citReturn.refused.foreignBooks': 'Ta spółka prowadzi księgi w innej walucie. Jej 03/TNDN wymaga rachunku zysków i strat w đồng (B02-DNSN), a Pacioli nie wylicza go z ksiąg prowadzonych w innej walucie, więc nie ma tu zeznania. Poproś księgowego, aby przygotował je z ksiąg w đồng lub ze sprawozdań w VND.',
    'citQuarters.refused.tt132Year': '{year} jest dla mikroprzedsiębiorstwa nadal według okólnika 132: jego rok obrotowy zaczął się przed 1 lipca 2026. Pacioli nie prowadzi sprawozdań okólnika 132, więc nie ma tu kwartałów za {year}. Od następnego roku są odczytywane z własnych ksiąg spółki.',
    'citQuarters.refused.typeChanged': 'Spółka stała się mikroprzedsiębiorstwem w trakcie {year}, więc księgi tego roku są częściowo według innego okólnika. Nie ma tu kwartałów za {year}: wylicza je jej księgowy.',
    'citQuarters.refused.noTaxGroup': 'Grupa podatkowa nie jest ustawiona na cały {year}. Ustaw grupę podatkową spółki od 1 stycznia {year} w Ustawieniach, a kwartały pójdą za nią.',
    'citQuarters.refused.noTaxGroupByOwner': 'Grupa podatkowa nie jest ustawiona na cały {year}. Grupę podatkową spółki od 1 stycznia {year} ustawia właściciel w Ustawieniach, a kwartały pójdą za nią.',
    'citQuarters.refused.taxGroupChanged': 'Przez część {year} spółka płaciła podatek dochodowy jako % przychodu (grupa podatkowa 1 lub 3), więc te kwartały nie objęłyby całego roku. Nie ma tu żadnych za {year}: wylicza je jej księgowy.',
    'citQuarters.refused.citOnRevenue': 'W swojej grupie podatkowej spółka płaci podatek dochodowy jako % przychodu, a nie od dochodu do opodatkowania, więc nie ma tu kwartałów od zysku. Jej podatek od przychodu jest na stronie Podatek od przychodu.',
    'citQuarters.refused.foreignBooks': 'Ta spółka prowadzi księgi w innej walucie. Jej kwartały wymagają danych w đồng, a Pacioli nie wylicza ich z ksiąg prowadzonych w innej walucie, więc nie ma tu kwartałów. Poproś księgowego, aby wyliczył je z ksiąg w đồng lub ze sprawozdań w VND.',
    'citReturn.refused.taxGroupLink': 'Ustaw grupę podatkową',
    'citReturn.refused.revenueTaxLink': 'Otwórz Podatek od przychodu',
    'citReturn.refused.nextYearLink': 'Pokaż {year}',
    'citReturn.line.A1': 'Zysk księgowy przed podatkiem dochodowym',
    'citReturn.line.B1': 'Korekty zwiększające zysk przed opodatkowaniem (B1 = B2+B3+B4+B5+B6+B7)',
    'citReturn.line.B4': 'Wydatki niestanowiące kosztów uzyskania przychodu',
    'citReturn.line.B8': 'Korekty zmniejszające zysk przed opodatkowaniem (B8 = B9+B10+B11+B12)',
    'citReturn.line.B13': 'Łączny dochód do opodatkowania (B13 = A1 + B1 − B8)',
    'citReturn.line.B14': 'Dochód do opodatkowania z działalności gospodarczej',
    'citReturn.line.C1': 'Dochód do opodatkowania (C1 = B14)',
    'citReturn.line.C4': 'Podstawa opodatkowania (C4 = C1 − C2 − C3)',
    'citReturn.line.C6': 'Podstawa opodatkowania po funduszu nauki i technologii (C6 = C4 − C5 = C7 + C8)',
    'citReturn.line.C7': 'Podstawa opodatkowania według stawki podstawowej',
    'citReturn.line.C7a': 'Stawka podstawowa (%)',
    'citReturn.line.C8': 'Podstawa opodatkowania według innej stawki bez ulg',
    'citReturn.line.C8a': 'Inna stawka bez ulg (%)',
    'citReturn.line.C9': 'Podatek z działalności według stawek bez ulg (C9 = C7 × C7a + C8 × C8a)',
    'citReturn.line.C17': 'Podatek należny z działalności (C17 = C9 − C10 − C14 − C15 − C16)',
    'citReturn.line.E': 'Podatek należny za rok (E = E1 + E2 + E5)',
    'citReturn.line.E1': 'Podatek z działalności gospodarczej',
    'citReturn.line.G': 'Podatek zapłacony w zaliczkach (G = G1 + G2 + G3 + G4 + G5)',
    'citReturn.line.G1': 'Nadpłata z poprzedniego roku, przeniesiona',
    'citReturn.line.G2': 'Zaliczki zapłacone w roku',
    'citReturn.line.H': 'Różnica między podatkiem należnym a zaliczkami',
    'citReturn.line.H1': 'Różnica dla działalności gospodarczej (H1 = E1 + E5 − G2)',
    'citReturn.line.I': 'Podatek do zapłaty do terminu złożenia zeznania (I = E − G = I1 + I2)',
    'citReturn.line.I1': 'Podatek do zapłaty z działalności (I1 = E1 + E5 − G1 − G2)',
    'vat.title': 'Rejestry faktur VAT',
    'vat.kind.sales': 'Sprzedaż (bán ra)',
    'vat.kind.purchase': 'Zakupy (mua vào)',
    'vat.emptySales': 'Brak faktur sprzedaży od {from} do {to}',
    'vat.emptyPurchase': 'Brak faktur zakupu od {from} do {to}',
    'vat.accounts': 'VAT odczytany z {accounts}',
    'vat.inCostAll': 'Firma nie odlicza tego VAT. Jest on ujęty w koszcie.',
    'vat.inCostSome': 'Firma nie odlicza {amount} z tego VAT. Ta kwota jest ujęta w koszcie.',
    'vat.inCostRow': 'w koszcie',
    'vat.col.rate': 'Stawka',
    'vat.col.invoices': 'Faktury',
    'vat.col.net': 'Netto',
    'vat.col.vat': 'VAT',
    'vat.col.invoice': 'Faktura',
    'vat.col.number': 'Seria / numer',
    'vat.col.taxId': 'NIP',
    'vat.return': 'faktura korygująca',
    // Task vp1 (issue 154): a line with no VAT template; the count over the
    // VAT invoice list and the GST register.
    'vat.rate.none': 'Bez stawki VAT',
    'invoiceList.count.invoices.one': '{count} faktura',
    'invoiceList.count.invoices.few': '{count} faktury',
    'invoiceList.count.invoices.many': '{count} faktur',
    'invoiceList.count.invoices.other': '{count} faktury',
    'invoiceList.count.lines.one': '{count} pozycja',
    'invoiceList.count.lines.few': '{count} pozycje',
    'invoiceList.count.lines.many': '{count} pozycji',
    'invoiceList.count.lines.other': '{count} pozycji',
    'activity.title': 'Działania agenta',
    'activity.col.when': 'Kiedy',
    'activity.col.tool': 'Narzędzie',
    'activity.col.agent': 'Agent',
    'activity.col.what': 'Dotyczy',
    'activity.col.reason': 'Uzasadnienie agenta',
    'activity.status.completed': 'Zakończone',
    'activity.status.failed': 'Nieudane',
    'activity.status.pending': 'W toku',
    'activity.more': 'Starsze działania',
    'activity.empty': 'Agent nie wykonał jeszcze żadnych działań',
    'activity.emptyHelp':
      'Każda zmiana, którą agent wprowadzi w księgach, pojawi się tutaj wraz z powodem.',
    // #11: drafts made in the approval UI, self-approval, Settings.
    'filter.selfApproved': 'Zatwierdzone przez siebie',
    'new.journalEntry': 'Nowe polecenie księgowania',
    'decision.selfBadge': 'Zatwierdzone przez siebie',
    'draft.title.journalEntry': 'Nowe polecenie księgowania',
    'draft.intro':
      'Przygotowujesz tu szkic i nic nie zostanie zaksięgowane, dopóki nie zostanie zatwierdzone. Jeśli zatwierdzisz własny szkic, decyzja zostanie zapisana jako zatwierdzenie przez siebie.',
    'draft.date': 'Data',
    'draft.remark': 'Opis',
    'draft.reference': 'Numer referencyjny (opcjonalnie)',
    'draft.lines': 'Pozycje',
    'draft.col.account': 'Konto',
    'draft.col.party': 'Kontrahent (pozycje należności lub zobowiązań)',
    'draft.col.debit': 'Wn',
    'draft.col.credit': 'Ma',
    'draft.line': 'Pozycja {n}',
    'draft.addLine': 'Dodaj pozycję',
    'draft.removeLine': 'Usuń pozycję {n}',
    'draft.totals': 'Razem Wn {debit} · razem Ma {credit}',
    'draft.difference': 'Różnica {difference}',
    'draft.balanced': 'Bilansuje się',
    'draft.save': 'Zapisz szkic',
    'draft.saving': 'Zapisywanie…',
    'draft.saved': 'Zapisano jako szkic {name}. Nic nie zostało zaksięgowane.',
    'draft.openDraft': 'Otwórz szkic',
    'draft.fix': 'Popraw pola oznaczone poniżej.',
    'draft.refused': 'Serwer odrzucił szkic: {message}',
    'draft.approvePost': 'Zatwierdź i zaksięguj',
    'draft.confirm.title': 'Zatwierdzić i zaksięgować własny szkic {name}?',
    'draft.confirm.own':
      'Ten zapis przygotowałeś Ty. Zatwierdzenie go samodzielnie zostanie zapisane jako zatwierdzenie przez siebie, z Twoim nazwiskiem.',
    'draft.confirm.posts': 'Co zostanie zaksięgowane',
    'draft.confirm.files': 'Pliki podpisane razem z nim',
    'draft.confirm.noFiles': 'Brak plików: do tego szkicu nic nie załączono.',
    'draft.confirm.reason': 'Uzasadnienie (wymagane, zapisywane z decyzją)',
    'draft.confirm.send': 'Tak, zatwierdź i zaksięguj',
    'draft.confirm.cancel': 'Wróć',
    'draft.confirm.sending': 'Zatwierdzanie i księgowanie…',
    'draft.issue.date': 'Podaj datę.',
    'draft.issue.twoLines':
      'Polecenie księgowania wymaga co najmniej dwóch pozycji.',
    'draft.issue.account': 'Wybierz konto.',
    'draft.issue.amountFormat': 'Sama kwota, np. 1500000 lub 12.50.',
    'draft.issue.amountWhole': 'W tej walucie tylko kwoty całkowite.',
    'draft.issue.amountDecimals': 'Najwyżej {decimals} miejsc po przecinku.',
    'draft.issue.oneSide': 'Wn albo Ma, nie oba.',
    'draft.issue.amount': 'Podaj kwotę Wn lub Ma.',
    'draft.issue.balance':
      'Wn {debit} i Ma {credit} różnią się o {difference}.',
    'decision.selfApproved':
      'Przygotowane i zatwierdzone przez: {name} ({kind}, zatwierdzenie przez siebie), {at}',
    'new.salesInvoice': 'Nowa faktura sprzedaży',
    'new.purchaseInvoice': 'Nowa faktura zakupu',
    'nav.settings': 'Ustawienia',
    'draft.sales.title': 'Nowa faktura sprzedaży',
    'draft.sales.party': 'Klient',
    'draft.sales.partyHelp': 'Nazwa klienta taka, jak w księgach.',
    'draft.sales.rate': 'Cena jednostkowa',
    'draft.sales.account': 'Konto należności (opcjonalnie)',
    'draft.sales.accountHelp':
      'Pozostaw puste, aby użyć domyślnego konta klienta. Klient bez domyślnego konta należności potrzebuje go tutaj.',
    'draft.sales.another': 'Nowa faktura sprzedaży',
    'draft.purchase.title': 'Nowa faktura zakupu',
    'draft.purchase.party': 'Dostawca',
    'draft.purchase.partyHelp': 'Nazwa dostawcy taka, jak w księgach.',
    'draft.purchase.rate': 'Koszt jednostkowy',
    'draft.purchase.account': 'Konto zobowiązań (opcjonalnie)',
    'draft.purchase.accountHelp':
      'Pozostaw puste, aby użyć domyślnego konta dostawcy. Dostawca bez domyślnego konta zobowiązań potrzebuje go tutaj.',
    'draft.purchase.invoiceSeries':
      'Seria faktury VAT (ký hiệu, opcjonalnie)',
    'draft.purchase.invoiceNumber':
      'Numer faktury VAT (số hóa đơn, opcjonalnie)',
    'draft.purchase.vatInvoiceHelp':
      'Z faktury VAT sprzedawcy, jeśli jest: seria z cyfrą wzoru na początku lub bez niej (1C26TAA albo C26TAA) i numer. Pacioli zapisuje każdą fakturę VAT raz.',
    'draft.issue.vatInvoicePair':
      'Podaj serię i numer razem.',
    'draft.issue.vatInvoiceInBooks':
      'Ta faktura VAT jest już w księgach jako {document}.',
    'draft.purchase.another': 'Nowa faktura zakupu',
    'draft.items': 'Pozycje',
    'draft.col.item': 'Towar lub usługa',
    'draft.col.quantity': 'Ilość',
    'draft.col.tax': 'Podatek',
    'draft.col.description': 'Opis (opcjonalnie)',
    'draft.noTax': 'Bez podatku',
    'draft.subtotal': 'Ilość × cena, przed podatkiem: {amount}',
    'draft.taxByCore':
      'Podatek i sumy są wyliczane przy zapisie; zobaczysz je przed zatwierdzeniem.',
    'draft.terms': 'Warunki (opcjonalnie)',
    'draft.supplierReference': 'Numer faktury dostawcy (opcjonalnie)',
    'draft.supplierReferenceHelp':
      'Numer w brzmieniu z faktury dostawcy. Powtórzony numer zostanie oznaczony jako możliwy duplikat, nigdy odrzucony.',
    'draft.issue.party': 'Podaj nazwę.',
    'draft.issue.oneItem': 'Faktura wymaga co najmniej jednej pozycji.',
    'draft.issue.item': 'Podaj towar lub usługę.',
    'draft.issue.quantity': 'Ilość większa od zera, np. 2 lub 1.5.',
    'draft.issue.rate': 'Podaj cenę.',
    'own.ask': 'Poproś o zatwierdzenie',
    'own.request': 'Wniosek',
    'own.postNow': 'Zaksięguj',
    'own.openApproval': 'Otwórz zatwierdzenie',
    'own.asked':
      'Poproszono o zatwierdzenie: {id} czeka na zatwierdzającego. Po zatwierdzeniu księguje je ze swojej strony osoba, która je przygotowała.',
    'own.secondOn':
      'Ta firma wymaga drugiego zatwierdzającego: Twoje szkice zatwierdza ktoś inny. Poproś o zatwierdzenie.',
    'own.postedSelf':
      'Zatwierdzone przez Ciebie (zatwierdzenie przez siebie) i zaksięgowane: {name}, zatwierdzenie {id}.',
    'own.posted': 'Zatwierdzone i zaksięgowane: {name}, zatwierdzenie {id}.',
    'own.postedHere': 'Zaksięgowano: {name}.',
    'own.readyToPost':
      'Zatwierdzone i przygotowane w interfejsie zatwierdzeń: zaksięguj je stąd.',
    'own.draftedInUi': 'przygotowane w interfejsie',
    'own.draftedBy': 'Przygotowane w interfejsie zatwierdzeń przez: {name}',
    'own.reasonLabel': 'Podane uzasadnienie',
    'own.requestAgainText':
      'Przygotowany tutaj i zatwierdzony wcześniejszym kluczem zatwierdzającego: w tej postaci nie zostanie zaksięgowany. Poproś ponownie o zatwierdzenie, a potem zatwierdź nową prośbę.',
    'own.requestAgain': 'Poproś ponownie o zatwierdzenie',
    'own.twoMakers':
      'Ten pakiet przygotowały obie te osoby.',
    'own.askedAgainFor':
      '{by} ponownie poprosił(a) o zatwierdzenie {at}, dla szkicu, który przygotował(a) {drafter}.',
    'own.askedAgainBy': '{by} ponownie poprosił(a) o zatwierdzenie {at}.',
    'own.earlierKey':
      '{id} zatwierdzono wcześniejszym kluczem zatwierdzającego.',
    'own.earlierInvalid':
      '{id} zatwierdzono, ale jego podpis nie potwierdza się dzisiejszym kluczem.',
    'own.requestedAgain': 'Ponownie poproszono o zatwierdzenie:',
    'own.requestFailed': 'Nie poproszono o zatwierdzenie: {message}',
    'own.failed': 'Nie zatwierdzono ani nie zaksięgowano: {message}',
    'own.note.self':
      'To Ty przygotowałeś ten szkic. Zatwierdzenie go samodzielnie zostanie zapisane jako zatwierdzenie przez siebie, z Twoim nazwiskiem.',
    'own.note.second':
      'To Ty przygotowałeś ten szkic, a ta firma wymaga drugiego zatwierdzającego: musi go zatwierdzić ktoś inny. Twoje zatwierdzenie zostałoby odrzucone.',
    'own.note.cashiersSecond':
      'To Ty policzyłeś(-aś) kasę lub poprosiłeś(-aś) o zatwierdzenie tego zamknięcia, a ta firma wymaga drugiego zatwierdzającego: musi je zatwierdzić ktoś inny. Twoje zatwierdzenie zostałoby odrzucone.',
    'own.note.cashiersSelf':
      'To Ty policzyłeś(-aś) kasę lub poprosiłeś(-aś) o zatwierdzenie tego zamknięcia. Jeśli sam(a) je zatwierdzisz, zostanie to zapisane jako samodzielne zatwierdzenie, z Twoim nazwiskiem.',
    'own.note.cashiersWayOut':
      'Jeśli nie ma innego zatwierdzającego, odrzuć ten pakiet. Potem {name} loguje się przy kasie i ponownie prosi o zatwierdzenie na stronie zmiany, a Ty możesz zatwierdzić tamten pakiet.',
    'own.note.countedWayOut':
      'Jeśli nie ma innego zatwierdzającego, właściciel może go dodać na stronie „Loginy” albo wyłączyć wymóg drugiego zatwierdzającego w Ustawieniach. Wtedy ten pakiet będzie można zatwierdzić.',
    'own.note.twoWayOut':
      'Jeśli zatwierdzać możecie tylko Wy dwoje, odrzuć ten pakiet. Potem {name} ponownie prosi o zatwierdzenie na stronie zmiany, a {second} może zatwierdzić nowy pakiet.',
    'own.note.delegate':
      'Pełnomocnik nie może zatwierdzić szkicu przygotowanego przez swojego mocodawcę ({name}). Decyduje Człowiek lub inny zatwierdzający.',
    'own.refused.selfApproval':
      'Pełnomocnik nie może zatwierdzić szkicu przygotowanego przez tego samego mocodawcę. Musi zdecydować Człowiek lub inny zatwierdzający. Nic nie zostało postanowione.',
    'own.refused.secondApprover':
      'Ta firma wymaga drugiego zatwierdzającego: nie możesz zatwierdzić tego, co sam(a) przygotowałeś(-aś), ani tego, co agent przygotował dla Ciebie. Nic nie zostało zatwierdzone ani zaksięgowane.',
    'own.refused.agentsRequest':
      'O to zatwierdzenie poprosił agent, więc to agent je księguje. Interfejs zatwierdzeń księguje tylko szkice przygotowane tutaj przez osobę. Nic nie zostało zaksięgowane.',
    'own.refused.pending':
      'To nie jest jeszcze zatwierdzone. Nic nie zostało zaksięgowane.',
    'own.refused.rejected':
      'To zostało odrzucone. Nic nie zostało zaksięgowane.',
    'own.refused.stale':
      'Szkic zmienił się po zatwierdzeniu. Poproś o zatwierdzenie ponownie. Nic nie zostało zaksięgowane.',
    'own.refused.invalid':
      'Podpis zatwierdzenia się nie weryfikuje. Nic nie zostało zaksięgowane; powiadom osobę, która prowadzi ten serwer.',
    // #95 (ui r138): named approvers and viewers, their sign-ins and refusals.
    'signin.person.approver':
      'To login zatwierdzającego z nazwiskiem: zatwierdzasz, księgujesz i tworzysz szkice pod nazwiskiem nadanym przez właściciela. Nie wpisujesz nazwiska.',
    'signin.person.viewer':
      'To login osoby przeglądającej: czytasz księgi pod nazwiskiem nadanym przez właściciela. Nie wpisujesz nazwiska.',
    'viewer.banner':
      'Zalogowano jako {name}, przeglądanie: możesz czytać księgi, nie możesz ich zmieniać.',
    'app.role.viewer': 'Przeglądający',
    'app.role.namedApprover': 'Zatwierdzający (własny klucz)',
    'credentials.refused.viewerNotAllowed':
      'Login przeglądającego służy tylko do czytania ksiąg: sprawozdań, ksiąg rachunkowych, budżetów i listy zatwierdzeń. Zatwierdzanie, księgowanie, szkice i ustawienia wymagają zatwierdzającego.',
    'credentials.refused.ownerOnly':
      'Robi to tylko właściciel (klucz zatwierdzającego firmy): tworzenie i cofanie loginów, ustawienia, blokada okresu, firmy, klucz agenta i kasjerzy. Twój login zatwierdzającego służy do zatwierdzania, księgowania i szkiców.',
    'credentials.refused.readNotRecorded':
      'Nie udało się zapisać tego odczytu, więc nie ma odpowiedzi: każdy odczyt przeglądającego lub zatwierdzającego z nazwiskiem jest zapisywany. Spróbuj ponownie; jeśli to się powtarza, powiedz właścicielowi.',
    'credentials.refused.nameMismatch':
      'Klucz zatwierdzającego właściciela zatwierdza jako {name} (tak ustawił właściciel), nie jako {given}. Zatwierdź jako {name} albo jako Delegate; inna osoba zatwierdza własnym kluczem zatwierdzającego. Nic nie zostało zatwierdzone.',
    'credentials.refused.viewerTokenInvalid':
      'Ten login przeglądającego został cofnięty albo jest nieznany: poproś właściciela o nowy.',
    'credentials.refused.approverTokenInvalid':
      'Ten login zatwierdzającego został cofnięty albo jest nieznany: poproś właściciela o nowy.',
    'decision.credential.owner':
      'Decyzję podjęto kluczem zatwierdzającego właściciela.',
    'decision.credential.person':
      'Decyzję podjęto własnym kluczem zatwierdzającego, {id}.',
    'decision.credential.named':
      'Decyzję podjęto własnym kluczem zatwierdzającego: {name}, {id}.',
    'decision.credential.revoked': '(login cofnięty {date})',
    'lapsed.revokedTitle':
      'To zatwierdzenie nie może już zaksięgować: login, którym je zatwierdzono, został cofnięty.',
    'lapsed.revokedBatchTitle':
      'Ten pakiet nie może już zaksięgować: login, którym go zatwierdzono, został cofnięty.',
    'lapsed.revokedRecord': 'Zapisano:',
    'lapsed.revoked':
      '{document} zatwierdzono kluczem zatwierdzającego z nazwiskiem, który cofnięto przed zaksięgowaniem ({at}). Nic nie zaksięguje. Poproś o zatwierdzenie ponownie: nową prośbę rozstrzygnie inny zatwierdzający.',
    'settings.signIns.title': 'Loginy dla innych osób',
    'settings.signIns.intro':
      'Zatwierdzający z nazwiskiem zatwierdzają, księgują i tworzą szkice pod własnym nazwiskiem; przeglądający czytają księgi. Twórz i cofaj loginy i sprawdzaj, co każdy czytał.',
    'settings.signIns.open': 'Otwórz loginy',
    'credentials.title': 'Loginy',
    'credentials.intro':
      'Osoby z własnym loginem. Zatwierdzający z nazwiskiem zatwierdza, księguje i tworzy szkice pod własnym nazwiskiem; przeglądający czyta księgi i niczego nie zmienia. Tworzy je i cofa tylko właściciel, czyli ty.',
    'credentials.reasonRequired': 'Podaj powód.',
    'credentials.owner.title': 'Twoje nazwisko jako właściciela',
    'credentials.owner.intro':
      'Klucz zatwierdzającego zatwierdza jako Człowiek pod tym nazwiskiem. Gdy jest ustawione, decyzja kluczem pod innym nazwiskiem jest odrzucana; Delegate zatwierdza pod własnym identyfikatorem.',
    'credentials.owner.is': 'Klucz zatwierdzającego zatwierdza jako {name}.',
    'credentials.owner.unset':
      'Nie ustawiono: klucz zatwierdzającego zatwierdza pod nazwiskiem wpisanym przy logowaniu.',
    'credentials.owner.name': 'Imię i nazwisko',
    'credentials.owner.saved':
      'Klucz zatwierdzającego zatwierdza teraz jako {name}.',
    'credentials.make.title': 'Utwórz login',
    'credentials.make.kind': 'Co robi ta osoba',
    'credentials.kind.approver': 'Zatwierdzający',
    'credentials.kind.viewer': 'Przeglądający',
    'credentials.kindHelp.approver':
      'Zatwierdza, księguje i tworzy szkice pod własnym nazwiskiem. Bez ustawień, loginów, firm, kasjerów i klucza agenta. To, co czyta, jest zapisywane.',
    'credentials.kindHelp.viewer':
      'Czyta sprawozdania, księgi, budżety i listę zatwierdzeń i niczego nie zmienia. To, co czyta, jest zapisywane.',
    'credentials.make.name': 'Imię i nazwisko',
    'credentials.make.nameHelp':
      'Osoba, dla której jest login: jej decyzje i odczyty są zapisywane pod tym nazwiskiem.',
    'credentials.make.nameRequired': 'Wpisz imię i nazwisko tej osoby.',
    'credentials.make.nameBad': 'Od 1 do 140 znaków, w jednym wierszu.',
    'credentials.make.send.approver': 'Utwórz login zatwierdzającego',
    'credentials.make.send.viewer': 'Utwórz login przeglądającego',
    'credentials.made.title.approver': 'Login zatwierdzającego: {name}',
    'credentials.made.title.viewer': 'Login przeglądającego: {name}',
    'credentials.made.once':
      'Pokazujemy go tylko raz. Nie da się go pokazać ponownie: jeśli zginie, cofnij go i utwórz nowy.',
    'credentials.made.token': 'Login',
    'credentials.made.tokenHelp.approver':
      'Przekaż go tej osobie, nigdy agentowi. Każdy, kto go ma, zatwierdza pod jej nazwiskiem.',
    'credentials.made.tokenHelp.viewer':
      'Przekaż go tej osobie. Każdy, kto go ma, czyta księgi pod jej nazwiskiem.',
    'credentials.made.added.approver':
      '{name} może się teraz logować jako zatwierdzający.',
    'credentials.made.added.viewer':
      '{name} może się teraz logować jako przeglądający.',
    'credentials.agentNow':
      'Od teraz twój agent potrzebuje klucza agenta tej firmy także na tym komputerze: loguje się tu osoba z własnym loginem. Bez klucza jego wywołania są odrzucane.',
    'credentials.list': 'Kto ma login',
    'credentials.group.you': 'Ty i twój agent',
    'credentials.none':
      'Nie ma jeszcze zatwierdzających z nazwiskiem ani przeglądających.',
    'credentials.col.name': 'Imię i nazwisko',
    'credentials.col.kind': 'Rodzaj',
    'credentials.col.made': 'Utworzono',
    'credentials.col.state': 'Stan',
    'credentials.madeBy': '{at}, przez {by}',
    'credentials.active': 'Aktywny',
    'credentials.revokedAt': 'Cofnięty {at} przez {by}: {reason}',
    'credentials.revoke': 'Cofnij',
    'credentials.revokeTitle': 'Cofnąć login: {name}?',
    'credentials.revokeWhat.approver':
      'Od następnego kroku login jest odrzucany. Zatwierdzone przez tę osobę i niezaksięgowane wnioski wygasają: każdy wymaga nowej decyzji. Jej decyzje zostają zapisane. Nie da się tego odwrócić.',
    'credentials.revokeWhat.viewer':
      'Od następnego kroku login jest odrzucany. To, co ta osoba czytała, zostaje zapisane. Nie da się tego odwrócić.',
    'credentials.revoked': 'Login cofnięty: {name}.',
    'credentials.lapsed':
      'Te wnioski wymagają nowej decyzji: zatwierdził je {name}, a nie zostały zaksięgowane.',
    'credentials.reads.open': 'Odczyty',
    'credentials.reads.title': 'Co czytał(a): {name}',
    'credentials.reads.intro':
      'Najnowsze najpierw, po 100. Każdy odczyt zapisano, zanim udzielono odpowiedzi.',
    'credentials.reads.total.one': 'Zapisano {count} odczyt',
    'credentials.reads.total.few': 'Zapisano {count} odczyty',
    'credentials.reads.total.many': 'Zapisano {count} odczytów',
    'credentials.reads.total.other': 'Zapisano {count} odczytu',
    'credentials.reads.none': 'Jeszcze nic nie czytano.',
    'credentials.reads.col.at': 'Kiedy',
    'credentials.reads.col.what': 'Co',
    'credentials.reads.newer': 'Nowsze',
    'credentials.reads.older': 'Starsze',
    'credentials.reads.page': 'Strona {page} z {pages}',
    'credentials.reads.close': 'Zamknij',
    // #95 P2 (core-dev 0cd70773): whom the agent drafts for.
    'approval.draftedFor.owner':
      'Przygotowane przez agenta dla właściciela (tak ustawił właściciel).',
    'approval.draftedFor.person':
      'Przygotowane przez agenta dla {id} (tak ustawił właściciel).',
    'approval.draftedFor.unknown':
      'Przygotowane przez agenta; Pacioli nie wie, dla kogo.',
    // #95 r139: Product/UX's look at r138.
    'approval.draftedFor.named':
      'Przygotowane przez agenta dla {name} ({id}), tak ustawił właściciel.',
    'credentials.read.approvals':
      'Lista zatwierdzeń',
    'credentials.read.approval':
      'Zatwierdzenie {id}',
    'credentials.read.batch':
      'Pakiet {id}',
    'credentials.read.ledger':
      'Księga konta {account}',
    'credentials.read.sources':
      'Pliki źródłowe: {doc}',
    'credentials.read.sourceFile':
      'Plik źródłowy',
    'credentials.read.statement':
      'Zestawienie kontrahenta (PDF)',
    'credentials.read.accounts':
      'Plan kont',
    'credentials.read.session':
      'Logowanie',
    'credentials.read.whoami':
      'Sprawdzenie, kto jest zalogowany',
    'credentials.read.company':
      'Dane firmy',
    'credentials.read.counts':
      'Liczba oczekujących wniosków',
    'credentials.read.times':
      '×{count}',
    'credentials.reads.hidden.one':
      'Ukryto {count} odczyt samej aplikacji (logowanie, dane firmy, licznik w menu).',
    'credentials.reads.hidden.few':
      'Ukryto {count} odczyty samej aplikacji (logowanie, dane firmy, licznik w menu).',
    'credentials.reads.hidden.many':
      'Ukryto {count} odczytów samej aplikacji (logowanie, dane firmy, licznik w menu).',
    'credentials.reads.hidden.other':
      'Ukryto {count} odczytu samej aplikacji (logowanie, dane firmy, licznik w menu).',
    'credentials.reads.showAll':
      'Pokaż wszystkie',
    'credentials.reads.hideBackground':
      'Ukryj odczyty samej aplikacji',
    'credentials.revokeLapses.one':
      'Jeśli cofniesz login, {count} wniosek zatwierdzony przez {name} wygaśnie przed zaksięgowaniem: {ids}.',
    'credentials.revokeLapses.few':
      'Jeśli cofniesz login, {count} wnioski zatwierdzone przez {name} wygasną przed zaksięgowaniem: {ids}.',
    'credentials.revokeLapses.many':
      'Jeśli cofniesz login, {count} wniosków zatwierdzonych przez {name} wygaśnie przed zaksięgowaniem: {ids}.',
    'credentials.revokeLapses.other':
      'Jeśli cofniesz login, {count} wniosku zatwierdzonego przez {name} wygaśnie przed zaksięgowaniem: {ids}.',
    'credentials.revokeLapsesNone':
      'Nic, co zatwierdził(a) {name}, nie czeka na zaksięgowanie: nic nie wygaśnie.',
    'credentials.revokeLapsesLookup':
      'Sprawdzone na tej stronie w liście zatwierdzeń. Przy cofnięciu to serwer decyduje, co wygasa, i to podaje.',
    'sources.viewer':
      'Pliki źródłowe nie są pokazywane osobie przeglądającej.',
    'route.blocked.owner':
      'Ta strona jest dla właściciela.',
    'route.blocked.viewer':
      'Ta strona nie jest dla osoby przeglądającej: ona tylko czyta księgi.',
    'inbox.tab.waitingAll':
      'Oczekujące',
    'inbox.tab.waitingAllCount':
      'Oczekujące ({count})',
    'till.ownerRunHelpNamed':
      'Ta kasa oprócz sprzedaży może też zatwierdzać i księgować. Każdy przy tym ekranie działa jako {name}: wyloguj się przed odejściem.',
    'credentials.draftsFor.title': 'Dla kogo pracuje twój agent',
    'credentials.draftsFor.intro':
      'Klucz agenta należy do firmy, nie do osoby. Powiedz, czyją pracę agent przygotowuje: gdy ta osoba zatwierdza prośbę agenta, zatwierdza własną pracę, co jest odrzucane, gdy wymagany jest drugi zatwierdzający. To twoje oświadczenie; Pacioli nie może go sprawdzić.',
    'credentials.draftsFor.warn':
      'Wymagany jest drugi zatwierdzający, ale nie powiedziałeś, dla kogo pracuje twój agent. Dopóki tego nie zrobisz, osoba może zatwierdzić to, co sama zleciła agentowi.',
    'credentials.draftsFor.is': 'Twój agent pracuje dla {who}.',
    'credentials.draftsFor.unset':
      'Nie ustawiono: Pacioli nie wie, dla kogo pracuje twój agent.',
    'credentials.draftsFor.revoked':
      'To logowanie odwołano {at}: wybierz ponownie.',
    'credentials.draftsFor.owner': 'Ty (właściciel)',
    'credentials.draftsFor.ownerInline': 'ciebie, właściciela',
    'credentials.draftsFor.none': 'Nie ustawiono',
    'credentials.draftsFor.change': 'Zmień',
    'credentials.draftsFor.save': 'Zapisz',
    'credentials.draftsFor.saved': 'Twój agent pracuje teraz dla {who}.',
    'credentials.draftsFor.cleared':
      'Usunięto: Pacioli nie wie, dla kogo pracuje twój agent.',
    'settings.title': 'Ustawienia',
    // Issue 247 (task st247): Settings' tabs, This device and Active company.
    'settings.tab.device': 'To urządzenie',
    'settings.tab.company': 'Bieżąca firma',
    'settings.tab.label': 'Ustawienia dla',
    'settings.intro.owner':
      'Wybierz ustawienia tego urządzenia lub zarządzaj bieżącą firmą.',
    'settings.intro.device': 'Wybierz ustawienia tego urządzenia.',
    'settings.focusMissed':
      'Ustawienie, do którego prowadzi ten link, nie jest dostępne dla tej firmy. Oto jej ustawienia.',
    'settings.jump.label': 'Przejdź do sekcji',
    'settings.jump.choose': 'Wybierz sekcję',
    'settings.device.intro':
      'Te ustawienia działają od razu na tym urządzeniu i nie zmieniają danych firmy.',
    'settings.device.look': 'Wygląd i język',
    'settings.device.theme.help':
      '„Jak na tym urządzeniu” oznacza jasny lub ciemny tryb ustawiony na urządzeniu.',
    'settings.device.sidebar': 'Panel boczny',
    'settings.device.sidebar.help':
      'Czy panel boczny jest otwarty na szerokim ekranie. Na małym ekranie Menu jest zawsze dostępne.',
    'settings.device.sidebar.shown': 'Widoczny',
    'settings.device.sidebar.hidden': 'Ukryty',
    'settings.device.saved': 'Zapisane na tym urządzeniu',
    'settings.device.name.label': 'Zapamiętana nazwa właściciela do logowania',
    'settings.device.name.help':
      'Wpisywana za Ciebie, gdy właściciel loguje się tutaj. Nie zmienia tego, kto jest teraz zalogowany.',
    'settings.device.name.none': 'Nie zapamiętano nazwy',
    'settings.device.name.save': 'Zapisz nazwę',
    'settings.device.name.forget': 'Zapomnij',
    'settings.device.name.saved': 'Nazwa zapisana na tym urządzeniu.',
    'settings.device.name.forgotten': 'To urządzenie nie pamięta już nazwy.',
    'settings.device.name.empty':
      'Wpisz nazwę do zapamiętania albo naciśnij Zapomnij.',
    'settings.device.name.notKept':
      'To urządzenie nie mogło tego zapisać, więc nie zostanie zapamiętane.',
    'settings.device.notices.label': 'Ukryte powiadomienia o walucie',
    'settings.device.notices.none':
      'Brak ukrytych powiadomień na tym urządzeniu.',
    'settings.device.notices.reset': 'Pokaż powiadomienia ponownie',
    'settings.device.notices.cleared':
      'Ukryte powiadomienia pojawią się ponownie tam, gdzie dotyczą.',
    'settings.device.notices.notCleared':
      'To urządzenie nie mogło ich wyczyścić. Spróbuj ponownie lub odśwież stronę.',
    'settings.device.app': 'Aplikacja',
    'settings.device.version': 'Wersja {version}',
    'settings.device.versionUnknown': 'Wersja nieznana',
    'settings.device.upToDate': 'Aktualna',
    'settings.device.newer': 'Dostępna jest nowsza wersja.',
    'settings.device.reload': 'Odśwież, aby zaktualizować',
    'settings.device.storage.title':
      'To urządzenie może nie zapamiętać Twoich wyborów',
    'settings.device.storage.text':
      'Pamięć urządzenia jest teraz niedostępna (okno prywatne lub blokada). Twoje wybory działają na tej stronie, dopóki jej nie opuścisz lub nie odświeżysz.',
    'settings.device.reloadAsk.title': 'Odświeżyć z niezapisaną zmianą?',
    'settings.device.reloadAsk.text':
      'Zmiana w zakładce Bieżąca firma nie jest zapisana. Odświeżenie ją usunie.',
    'settings.device.reloadAsk.back': 'Wróć do zmiany',
    'settings.device.reloadAsk.anyway': 'Odśwież mimo to',
    'settings.device.notices.count.one':
      '{count} powiadomienie o walucie jest ukryte dla Twojego logowania na tym urządzeniu.',
    'settings.device.notices.count.few':
      '{count} powiadomienia o walucie są ukryte dla Twojego logowania na tym urządzeniu.',
    'settings.device.notices.count.many':
      '{count} powiadomień o walucie jest ukrytych dla Twojego logowania na tym urządzeniu.',
    'settings.device.notices.count.other':
      '{count} powiadomienia o walucie są ukryte dla Twojego logowania na tym urządzeniu.',
    'settings.on': 'Włączone',
    'settings.off': 'Wyłączone',
    'settings.second.title': 'Wymagaj drugiego zatwierdzającego',
    'settings.second.what':
      'Gdy to jest włączone, nikt nie zatwierdza szkicu, który sam przygotował w interfejsie zatwierdzeń: musi to zrobić ktoś inny. Nie dotyczy to szkiców przygotowanych przez agenta; te zawsze wymagają zatwierdzającego.',
    'settings.second.state': 'Teraz: {state}',
    'settings.second.switch': 'Wymagaj zatwierdzenia przez drugą osobę',
    'settings.reason': 'Uzasadnienie (wymagane, zapisywane ze zmianą)',
    'settings.reasonHelp':
      'Zapisywane jako działanie zatwierdzającego: {name} (Człowiek).',
    'settings.changed':
      'Wymaganie drugiego zatwierdzającego jest teraz: {state} (zapisane jako {id}).',
    'settings.unchanged': 'Nic się nie zmieniło: ustawienie już takie było.',
    'settings.refused': 'Nie zmieniono: {message}',
    'settings.confirm.on': 'Włączyć wymaganie drugiego zatwierdzającego?',
    'settings.confirm.off': 'Wyłączyć wymaganie drugiego zatwierdzającego?',
    'settings.confirm.onWhat':
      'Od teraz nikt nie może zatwierdzić własnego szkicu, a wcześniejsze zatwierdzenie przez siebie, jeszcze niezaksięgowane, nie zostanie zaksięgowane.',
    'settings.confirm.offWhat':
      'Wtedy osoba może zatwierdzić szkic, który sama przygotowała w interfejsie; każda taka decyzja jest zapisywana jako zatwierdzenie przez siebie.',
    'settings.confirm.send': 'Tak, zmień',
    'settings.log.title': 'Działania zatwierdzających',
    'settings.log.empty': 'Na razie bez zmian.',
    'settings.log.keyReplaced':
      'Wymieniono klucz zatwierdzającego: {from} → {to}',
    'settings.log.keyReplacedReason':
      'Pacioli uruchomiono z innym kluczem zatwierdzającego. Zatwierdzenia podjęte wcześniejszym kluczem niczego nie księgują, dopóki nie zostaną ponownie zgłoszone i zatwierdzone.',
    'settings.log.id': 'Id',
    'settings.log.at': 'Kiedy',
    'settings.log.who': 'Kto',
    'settings.log.reason': 'Uzasadnienie',
    'settings.log.change': 'Zmiana',
    // #35 in #11's steps: a closed period, a batch post that stopped.
    'own.refused.periodLocked':
      'Księgi są zamknięte do {lockDate} włącznie; ten dokument ma datę {date}. Nie można go zatwierdzić ani zaksięgować, dopóki zatwierdzający nie otworzy ponownie okresu. Nic nie zostało zatwierdzone ani zaksięgowane.',
    'own.refused.periodLockedPlain':
      'Ten dokument ma datę w zamkniętym okresie. Nie można go zatwierdzić ani zaksięgować, dopóki zatwierdzający nie otworzy ponownie okresu. Nic nie zostało zatwierdzone ani zaksięgowane.',
    'own.batchStopped':
      'Nie wszystko zaksięgowano. Zaksięgowane dokumenty: {posted}. Zatrzymano na {doc}: {reason}',
    // v0.3 (r14): month end (#35), quotes (#12), prices and units (#14, #17).
    'nav.monthEnd': 'Zamknięcie miesiąca',
    'nav.quotes': 'Oferty',
    'nav.prices': 'Ceny i jednostki',
    // Task hm6 (G3 area 6): Home on its template.
    'home.intro': '{country} · {currency} · rok obrotowy {from}–{to}',
    'home.approval.oneTitle': '1 prośba czeka na zatwierdzenie',
    'home.approval.oneDetail': '{what} dla: {who}, prośba z {when}.',
    'home.approval.oneDetailNoParty': '{what}, prośba z {when}.',
    'home.approval.oldestDetail':
      'Najstarsza: {what} dla: {who}, prośba z {when}.',
    'home.approval.oldestDetailNoParty': 'Najstarsza: {what}, prośba z {when}.',
    'home.approval.review': 'Sprawdź',
    'home.approval.reviewAll': 'Przejrzyj je',
    'home.approval.waitedToday': 'Dziś',
    'home.approval.writtenOff':
      'Rozliczone zadłużenie: {settled}, w tym odpisano {writtenOff}.',
    'home.approval.oldestUnit': 'czeka najstarsza',
    'home.approval.askedUnit': 'wysłano najstarszą',
    'home.approval.failed':
      'Pacioli nie mógł odczytać, co czeka na Twoje zatwierdzenie. Nic nie zostało zmienione.',
    'home.approval.documents.one': 'dokument',
    'home.approval.documents.few': 'dokumenty',
    'home.approval.documents.many': 'dokumentów',
    'home.approval.documents.other': 'dokumentu',
    'home.approval.waited.one': '{count} dzień',
    'home.approval.waited.few': '{count} dni',
    'home.approval.waited.many': '{count} dni',
    'home.approval.waited.other': '{count} dnia',
    'home.approval.changed.one': 'Zmieniona od wniosku: {count}.',
    'home.approval.changed.few': 'Zmienione od wniosku: {count}.',
    'home.approval.changed.many': 'Zmienionych od wniosku: {count}.',
    'home.approval.changed.other': 'Zmienionych od wniosku: {count}.',
    'home.close.title': 'Zamknij: {month}',
    'home.close.ready': '{month}: gotowy do zamknięcia',
    'home.close.open': 'Otwarte: {what}.',
    'home.close.readyDetail':
      'Nic nie jest otwarte: brak szkiców, próśb i linii bankowych.',
    'home.close.behind': '{month} skończył się ponad miesiąc temu.',
    'home.close.action': 'Otwórz zamknięcie miesiąca',
    'home.close.item.trialBalance':
      'zestawienie obrotów i sald się nie bilansuje',
    'home.close.item.trialBalance.owner': 'księgi się nie zgadzają',
    'home.close.unit.one': 'otwarta sprawa',
    'home.close.unit.few': 'otwarte sprawy',
    'home.close.unit.many': 'otwartych spraw',
    'home.close.unit.other': 'otwartej sprawy',
    'home.close.item.drafts.one': '{count} szkic niezaksięgowany',
    'home.close.item.drafts.few': '{count} szkice niezaksięgowane',
    'home.close.item.drafts.many': '{count} szkiców niezaksięgowanych',
    'home.close.item.drafts.other': '{count} szkicu niezaksięgowanego',
    'home.close.item.approvals.one': '{count} prośba bez decyzji',
    'home.close.item.approvals.few': '{count} prośby bez decyzji',
    'home.close.item.approvals.many': '{count} próśb bez decyzji',
    'home.close.item.approvals.other': '{count} prośby bez decyzji',
    'home.close.item.bank.one': '{count} linia bankowa niedopasowana',
    'home.close.item.bank.few': '{count} linie bankowe niedopasowane',
    'home.close.item.bank.many': '{count} linii bankowych niedopasowanych',
    'home.close.item.bank.other': '{count} linii bankowej niedopasowanej',
    'home.return.today': 'Termin mija dziś.',
    'home.return.unit': 'termin',
    'home.return.action': 'Otwórz deklarację',
    'home.return.inDays.one': 'Za {count} dzień.',
    'home.return.inDays.few': 'Za {count} dni.',
    'home.return.inDays.many': 'Za {count} dni.',
    'home.return.inDays.other': 'Za {count} dnia.',
    'home.threshold.title': 'Próg e-faktur',
    'home.threshold.ofUnit': 'z 1 mld đồngów',
    'home.threshold.crossedUnit': 'przekroczony',
    'home.overdue.action': 'Zobacz, kto zalega',
    'home.overdue.title.one': '{count} klient zalega',
    'home.overdue.title.few': '{count} klientów zalega',
    'home.overdue.title.many': '{count} klientów zalega',
    'home.overdue.title.other': '{count} klienta zalega',
    'home.overdue.oldest.one':
      'Najstarsza: {invoice}, {count} dzień po terminie.',
    'home.overdue.oldest.few':
      'Najstarsza: {invoice}, {count} dni po terminie.',
    'home.overdue.oldest.many':
      'Najstarsza: {invoice}, {count} dni po terminie.',
    'home.overdue.oldest.other':
      'Najstarsza: {invoice}, {count} dnia po terminie.',
    'home.agent.title': 'Połącz swojego agenta',
    'home.agent.detail':
      'Agent zapisuje sprzedaż, rachunki i linie bankowe. Nic nie jest księgowane bez Twojej zgody.',
    'home.agent.action': 'Połącz',
    'home.uncheckedLine': 'Pacioli nie mógł sprawdzić: {what}.',
    'home.unchecked.close': 'zamknięcie miesiąca',
    'home.unchecked.overdue': 'zaległe faktury',
    'home.unchecked.household': 'deklaracje gospodarstwa',
    'home.band.closed': 'Księgi zamknięte',
    'home.band.to': 'Do {date}',
    'home.band.notYet': 'Jeszcze nie',
    'home.band.stillOpen': '{month}: nadal otwarty',
    'home.band.upToDate': 'Na bieżąco',
    'home.band.booksStart': 'Księgi od {date}',
    'home.band.bank': 'Bank uzgodniony',
    'home.band.bankLink': 'Bank',
    'home.band.noStatement': 'Brak wyciągu bankowego',
    'home.band.differs': '{account}: wyciąg i księgi się różnią',
    'home.band.differsMany.one': '{count} konto: wyciąg i księgi się różnią',
    'home.band.differsMany.few': '{count} konta: wyciąg i księgi się różnią',
    'home.band.differsMany.many': '{count} kont: wyciąg i księgi się różnią',
    'home.band.differsMany.other': '{count} konta: wyciąg i księgi się różnią',
    'home.band.linesOpen.one': '{count} linia do dopasowania',
    'home.band.linesOpen.few': '{count} linie do dopasowania',
    'home.band.linesOpen.many': '{count} linii do dopasowania',
    'home.band.linesOpen.other': '{count} linii do dopasowania',
    'home.band.accounts.one': '{count} konto',
    'home.band.accounts.few': '{count} konta',
    'home.band.accounts.many': '{count} kont',
    'home.band.accounts.other': '{count} konta',
    'home.band.return': 'Następna deklaracja',
    'home.band.due': 'Termin {date}',
    'home.band.agent': 'Twój agent',
    'home.band.lastRecorded': 'Ostatni zapis {when}',
    'home.band.notConnected': 'Niepołączony',
    'home.band.nothingYet': 'Jeszcze nic nie zapisał',
    'home.band.connectAbove': 'Połącz w sekcji powyżej',
    'home.band.activity': 'Aktywność agenta',
    'home.year.title': 'Rok do dziś',
    'home.year.income': 'Przychody',
    'home.year.expense': 'Koszty',
    'home.year.net': 'Zysk netto',
    'home.year.cash': 'Środki w banku',
    'home.year.thisMonth': 'W tym miesiącu:',
    'home.year.openBook': 'Otwórz {book}',
    'home.year.booksDiffer': 'Suma w księdze może się różnić od tych kwot: jej wzór pomija część przychodów lub kosztów.',
    'home.year.noExpenseBook': 'Nie prowadzisz księgi kosztów, więc dla kosztów i zysku nie ma księgi do otwarcia.',
    'home.year.openPl': 'Zobacz, z czego składają się te kwoty, w rachunku zysków i strat',
    'home.year.toDate': 'Od początku roku',
    'home.year.noLoss': 'Żadnego miesiąca ze stratą',
    'home.year.lossMonths.one': '{count} miesiąc ze stratą',
    'home.year.lossMonths.few': '{count} miesiące ze stratą',
    'home.year.lossMonths.many': '{count} miesięcy ze stratą',
    'home.year.lossMonths.other': '{count} miesiąca ze stratą',
    'home.year.cashNote.one': 'W księgach dziś, {count} konto',
    'home.year.cashNote.few': 'W księgach dziś, {count} konta',
    'home.year.cashNote.many': 'W księgach dziś, {count} kont',
    'home.year.cashNote.other': 'W księgach dziś, {count} konta',
    'home.monthEnd': 'Zamknięcie miesiąca',
    'docPage.fromQuote': 'Utworzona z oferty',
    'settings.log.more': 'Pokaż starsze',
    'close.title': 'Zamknięcie miesiąca',
    'close.intro':
      'Sprawdź, co jest jeszcze otwarte w okresie, a potem zamknij księgi do jego ostatniego dnia. Niczego z datą do dnia zamknięcia włącznie nie można zaksięgować ani anulować, dopóki zatwierdzający nie otworzy okresu ponownie.',
    'close.lockedTo': 'Księgi są zamknięte do {date} włącznie.',
    'close.notLocked': 'Księgi nie są jeszcze zamknięte za żaden okres.',
    'close.lastChange': 'Ostatnia zmiana: {who}, {at}: {reason}',
    'close.controlFindings': 'Otwarte ustalenia kontrolne: {count} ({kinds}). Nie wstrzymują zamknięcia.',
    'close.controlFindingsLink': 'Przejrzyj je',
    'close.check.title': 'Przed zamknięciem: co jest jeszcze otwarte',
    'close.ready':
      'Gotowe do zamknięcia {from} – {to}: nic nie jest otwarte, a zestawienie obrotów i sald się bilansuje.',
    'close.ready.owner': 'Gotowe do zamknięcia {from} – {to}: nic nie jest otwarte, a księgi się zgadzają.',
    'close.notReady':
      'Okres {from} – {to} nie jest gotowy do zamknięcia. Otwarte: {count}.',
    // v121 (issue 124): what the period's statements leave out, apart from ready.
    'close.leftOut.higher':
      '{form} pomija konto {account}, {amount} w tym okresie, więc zysk jest o {amount} wyższy niż przychody minus koszty w księgach i nie zgodzi się z kapitałem własnym w {position}. Rozlicz lub zamknij konto {account}, zanim oprzesz się na zysku.',
    'close.leftOut.lower':
      '{form} pomija konto {account}, {amount} w tym okresie, więc zysk jest o {amount} niższy niż przychody minus koszty w księgach i nie zgodzi się z kapitałem własnym w {position}. Rozlicz lub zamknij konto {account}, zanim oprzesz się na zysku.',
    'close.leftOut.position':
      '{form} pomija konto {account}, saldo {amount} na dzień {date}, więc jego sumy go nie obejmują. Rozlicz lub przenieś saldo, zanim oprzesz się na sprawozdaniu.',
    'close.openingStock.twice':
      'Zapasy otwarcia o wartości {amount} są policzone dwa razy: są w bilansie otwarcia i przyjęto je też według pozycji. Poproś agenta o szkic zapisu, który to skoryguje.',
    'close.openingStock.changed':
      'Zapasy otwarcia zmieniły się, odkąd skorygował je zapis {entries}, więc wartość zapasów w księgach nie zgadza się z pozycjami. Poproś agenta, aby wycofał {entries} i przygotował zapis ponownie.',
    'close.openingStock.first':
      'Trzeba to poprawić przed zamknięciem ksiąg za {date}.',
    'close.openingStock.reopen':
      'Dzień {date} jest już zamknięty (księgi zamknięto do {lock}), więc najpierw otwórz je ponownie.',
    'close.openingStock.waiting':
      'Zapasy otwarcia o wartości {amount} są policzone dwa razy, dopóki {entries} nie zostanie zaksięgowany. Czeka na zatwierdzenie lub zaksięgowanie.',
    'close.leftOut.unread': 'Nie udało się odczytać {form} za ten okres: {message}',
    'close.item.drafts': 'Niezaksięgowane szkice: {count}',
    'close.item.drafts.ok': 'Brak niezaksięgowanych szkiców.',
    'close.item.approvals': 'Otwarte zatwierdzenia: {count}',
    'close.item.approvals.ok': 'Brak otwartych zatwierdzeń.',
    'close.item.bank': 'Nieuzgodnione pozycje wyciągu bankowego: {count}',
    'close.item.bank.ok': 'Wszystkie pozycje wyciągu bankowego są uzgodnione.',
    'close.item.trialBalance': 'Zestawienie obrotów i sald się nie bilansuje.',
    'close.item.trialBalance.owner': 'Księgi się nie zgadzają. Pokaż to księgowemu.',
    'close.item.trialBalance.ok': 'Zestawienie obrotów i sald się bilansuje.',
    'close.item.trialBalance.ok.owner': 'Księgi się zgadzają.',
    'close.drafts': 'Szkice z datą w okresie: {count}',
    'close.approvals': 'Otwarte zatwierdzenia w okresie: {count}',
    'close.batchInPeriod': 'dokumenty w okresie: {count}',
    'close.bank': 'Nieuzgodnione pozycje wyciągu: {count}',
    'close.col.document': 'Dokument',
    'close.col.description': 'Opis',
    'close.openBank': 'Otwórz stronę banku',
    'close.tbBalanced': 'Zestawienie obrotów i sald za okres się bilansuje.',
    'close.tbNotBalanced':
      'Zestawienie obrotów i sald za okres się nie bilansuje.',
    'close.tbNotBalanced.owner': 'Księgi za ten okres się nie zgadzają.',
    'close.openTb': 'Otwórz zestawienie obrotów i sald',
    'close.tbSplit': 'Salda Wn na początek {opening}, obroty Wn w okresie {period}, salda Wn na koniec {closing}.',
    'close.tbOpeningIncludes': 'Jak w zestawieniu obrotów i sald, początek obejmuje zapis bilansu otwarcia, od którego zaczynają się księgi:',
    // Issue 186: balances in another currency at no revaluation's rate.
    'close.equityOut': 'Kapitał liczony poza kapitałem własnym na koniec okresu: {count}',
    'close.equityOutLink': 'Zobacz w bilansie',
    'close.noSchedule': 'Konta z saldem opłaconym lub otrzymanym z góry i bez harmonogramu: {count}. Nadal możesz zamknąć miesiąc.',
    'close.noScheduleLink': 'Zobacz konta',
    'close.rates.title': 'Salda w innej walucie do sprawdzenia: {count}',
    'close.rates.see': 'Pokaż je',
    'close.rates.help': 'Nie znaleziono dla nich przeszacowania z dnia {date} albo zmieniły się po nim. Jeśli kurs się nie zmienił, nie trzeba nic robić. W przeciwnym razie poproś agenta o ich przeszacowanie.',
    'close.rates.owes': '{amount} długu',
    'close.rates.locked': 'Księgi są zamknięte do {lock}, więc teraz nie można zaksięgować niczego z datą {date}.',
    'close.rates.helpLocked': 'Nie znaleziono dla nich przeszacowania z dnia {date} albo zmieniły się po nim. Jeśli kurs się nie zmienił, nie trzeba nic robić. W przeciwnym razie otwórz księgi ponownie do daty sprzed {date}, na dole tej strony, a potem poproś agenta o przeszacowanie.',
    'close.rates.helpAskOwner': 'Nie znaleziono dla nich przeszacowania z dnia {date} albo zmieniły się po nim. Jeśli kurs się nie zmienił, nie trzeba nic robić. W przeciwnym razie poproś właściciela o ponowne otwarcie ksiąg do daty sprzed {date}, a potem poproś agenta o przeszacowanie.',
    'close.rates.ownerCanClose': 'Właściciel nadal może zamknąć okres.',
    'close.rates.closingAgain': 'Zapisy zamykające rok są już zaksięgowane. Po przeszacowaniu poproś agenta o ponowne przygotowanie zapisów zamykających, aby objęły też zysk lub stratę kursową.',
    'close.rates.canClose': 'Nadal możesz zamknąć okres.',
    'close.rates.accounts': 'Konta ({count})',
    'close.rates.invoices': 'Nierozliczone faktury ({count})',
    'close.rates.balance': 'Saldo',
    'close.rates.inBooks': 'W księgach',
    'close.rates.revaluation': 'Przeszacowanie',
    'close.rates.noneFound': 'Nie znaleziono',
    'close.rates.changedSince': 'Zmienione po',
    'close.rates.owed': 'Pozostało do zapłaty',
    'close.rates.showAll': 'Pokaż wszystkie ({count})',
    'close.yearEnd':
      '{date} to ostatni dzień roku obrotowego. Zaksięgowane zapisy zamykające: {posted}. Zapisy zamykające w szkicu: {drafts}.',
    'close.yearEndFirst': '{end} to ostatni dzień pierwszego roku obrotowego, {start} – {end}. Zaksięgowane zapisy zamykające: {posted}. Zapisy zamykające w szkicu: {drafts}.',
    'close.change.title': 'Zamknij lub otwórz księgi',
    'close.reason': 'Uzasadnienie (wymagane, zapisywane w dzienniku zmian)',
    'close.reasonHelp':
      'Zapisywane z Twoim nazwiskiem ({name}, Człowiek). Ponowne otwarcie wymaga co najmniej 10 znaków.',
    'close.closeTo': 'Zamknij księgi do {date}',
    'close.alreadyClosed':
      'Ten okres jest już zamknięty (księgi są zamknięte do {date}).',
    'close.reopen.title': 'Otwórz ponownie',
    'close.reopen.what':
      'Przesuń datę zamknięcia wstecz albo ją usuń. Dokumenty z datą po nowej dacie znów można księgować lub anulować.',
    'close.reopen.to': 'Zamknięte do (wcześniejsza data)',
    'close.reopen.remove': 'Usuń blokadę',
    'close.reopen.send': 'Otwórz ponownie…',
    'close.issue.reason': 'Podaj uzasadnienie.',
    'close.issue.reopenReason':
      'Ponowne otwarcie wymaga uzasadnienia o długości co najmniej 10 znaków.',
    'close.issue.reopenDate': 'Wybierz wcześniejszą datę albo usuń blokadę.',
    'close.issue.notEarlier':
      'Aby otworzyć ponownie, data musi być wcześniejsza niż obecna data zamknięcia.',
    'close.confirm.closeTitle': 'Zamknąć księgi do {date}?',
    'close.confirm.closeWhat':
      'Niczego z datą do {date} włącznie, w tym okresie ani we wcześniejszych, nie można zaksięgować ani anulować, dopóki zatwierdzający nie otworzy okresu ponownie.',
    'close.confirm.stillOpen':
      'W tym okresie wciąż otwarte: {count}. Po zamknięciu tych szkiców i zatwierdzeń nie da się zaksięgować, dopóki okres nie zostanie otwarty ponownie.',
    'close.confirm.openList': 'Co pozostaje otwarte:',
    'close.reviewOpen.one': 'Przejrzyj {count} otwartą pozycję',
    'close.reviewOpen.few': 'Przejrzyj {count} otwarte pozycje',
    'close.reviewOpen.many': 'Przejrzyj {count} otwartych pozycji',
    'close.reviewOpen.other': 'Przejrzyj {count} otwartej pozycji',
    'close.closeAnyway': 'Zamknij mimo to…',
    'close.confirm.closeSend': 'Tak, zamknij księgi',
    'close.confirm.moveTitle': 'Otworzyć ponownie: zamknięte tylko do {date}?',
    'close.confirm.moveWhat':
      'Dokumenty z datą po {date} do {lock} znów można księgować lub anulować.',
    'close.confirm.removeTitle': 'Usunąć blokadę?',
    'close.confirm.removeWhat':
      'Żaden okres nie pozostaje zamknięty: dokumenty z datą do {lock} znów można księgować lub anulować.',
    'close.confirm.reopenSend': 'Tak, otwórz ponownie',
    'close.done.closed': 'Księgi są teraz zamknięte do {date}.',
    'close.done.moved':
      'Otwarto ponownie: księgi są teraz zamknięte tylko do {date}.',
    'close.done.removed':
      'Otwarto ponownie: żaden okres nie jest teraz zamknięty.',
    'close.done.unchanged':
      'Nic się nie zmieniło: księgi były już tak zamknięte.',
    'close.refused': 'Nie zmieniono: {message}',
    'close.historyCount.one': '{count} zmiana',
    'close.historyCount.few': '{count} zmiany',
    'close.historyCount.many': '{count} zmian',
    'close.historyCount.other': '{count} zmiany',
    'close.history.title': 'Historia zamknięć i ponownych otwarć',
    'close.history.empty': 'Księgi nigdy nie były zamykane.',
    'close.history.change': 'Zmiana',
    'close.history.lock': 'Zamknięto: {before} → {after}',
    'close.history.reopen': 'Otwarto ponownie: {before} → {after}',
    'close.history.none': 'brak zamknięcia',
    'quotes.title': 'Oferty',
    'quotes.intro':
      'Oferty sprzedaży, od najnowszych, z fakturami i zamówieniami utworzonymi z każdej z nich. Oferta nigdy nie jest księgowana.',
    'quotes.filter.all': 'Wszystkie',
    // #75 task 75 v2: open, nothing made from it (no invoice, no order).
    'quotes.filter.open': 'Otwarte',
    'quotes.filter.notInvoiced': 'Bez faktury',
    'quotes.filter.invoiced': 'Zafakturowane',
    'quotes.empty': 'Brak ofert.',
    'quotes.col.quote': 'Oferta',
    'quotes.col.customer': 'Klient',
    'quotes.col.total': 'Razem',
    'quotes.col.invoices': 'Faktury i zamówienia',
    // #75 task 75 v2: no invoice and no order made from it.
    'quotes.nothingYet': 'Jeszcze nic',
    'quotes.ordered': 'Zamówiono:',
    // #75 task 75 v2 (lead): the order it became is still a draft.
    'quotes.orderDrafted': 'Szkic zamówienia:',
    'quotes.orderedMore.one': 'i jeszcze {count}',
    'quotes.orderedMore.few': 'i jeszcze {count}',
    'quotes.orderedMore.many': 'i jeszcze {count}',
    'quotes.orderedMore.other': 'i jeszcze {count}',
    'quotes.truncated': 'Pokazano najnowsze: {count}.',
    'quotes.count.one': '{count} oferta',
    'quotes.count.few': '{count} oferty',
    'quotes.count.many': '{count} ofert',
    'quotes.count.other': '{count} oferty',
    'quotes.back': 'Wszystkie oferty',
    'quotes.heading': 'Oferta',
    'quotes.neverPosts':
      'Oferta nigdy nie jest księgowana: nie ma zatwierdzenia ani zapisów w księdze. Faktura utworzona z oferty jest zatwierdzana i księgowana jak każda faktura.',
    'quotes.priceList': 'Cennik',
    'quotes.terms': 'Warunki',
    'quotes.invoicesTitle': 'Faktury utworzone z tej oferty',
    'quotes.noInvoices': 'Jeszcze żadnej.',
    'quotes.ordersTitle': 'Zamówienia utworzone z tej oferty',
    'quotes.noOrders': 'Jeszcze żadnego.',
    'prices.title': 'Ceny i jednostki',
    'prices.intro':
      'Cenniki podają stawkę pozycji, gdy agent przygotowuje szkic; jednostki pozwalają wprowadzić pozycję w kartonach, opakowaniach lub innych jednostkach i zapisać ją w jednostce magazynowej towaru. Tutaj tylko do odczytu.',
    'prices.tab.prices': 'Cenniki',
    'prices.tab.units': 'Jednostki',
    'prices.empty': 'Brak cenników.',
    'prices.col.list': 'Cennik',
    'prices.col.for': 'Dla',
    'prices.col.rates': 'Stawki',
    'prices.col.state': 'Stan',
    'prices.for.Sales': 'Sprzedaż',
    'prices.for.Purchases': 'Zakupy',
    'prices.for.Both': 'Sprzedaż i zakupy',
    'prices.enabled': 'W użyciu',
    'prices.disabled': 'Nieużywany',
    'prices.back': '← Ceny i jednostki',
    'prices.noRates': 'Ten cennik nie ma stawek.',
    'prices.rateCount.one': '{count} cena',
    'prices.rateCount.few': '{count} ceny',
    'prices.rateCount.many': '{count} cen',
    'prices.rateCount.other': '{count} ceny',
    'units.title': 'Jednostki',
    'units.col.unit': 'Jednostka',
    'units.col.quantities': 'Ilości',
    'units.whole': 'Tylko liczby całkowite',
    'units.fractions': 'Dozwolone ułamki',
    'units.conversions': 'Przeliczniki towarów',
    'units.noConversions': 'Żaden towar nie ma jeszcze innej jednostki.',
    'units.col.conversion': 'Przelicznik',
    'units.factor': '1 {unit} = {factor} {stockUnit}',
    'units.how':
      'Pozycja wprowadzona w innej jednostce jest zapisywana i księgowana w jednostce magazynowej towaru: ilość × przelicznik, stawka ÷ przelicznik.',
    'unit.line': '{quantity} {unit} po {rate}',
    'unit.asEntered': 'Jak wprowadzono: {entered} ({stock})',
    'unit.asEnteredUnsigned':
      'Jak wprowadzono, nie objęte podpisem: {entered} ({stock})',
    'unit.stock': '= {quantity} {unit}',
    'unit.stockRate': '= {rate} za {unit}',
    // r15: cash flow, equity, statutory forms, tax templates, contacts and leads.
    'nav.reports': 'Raporty',
    'nav.lists': 'Listy',
    'nav.cashFlow': 'Przepływy pieniężne',
    'nav.changesInEquity': 'Zmiany w kapitale własnym',
    'nav.statutoryForms': 'Formularze ustawowe',
    'nav.taxTemplates': 'Szablony podatków',
    'nav.contacts': 'Kontakty i leady',
    'docPage.contacts': 'Kontakty: {party}',
    // Issue 239 round 4: the cash bridge tab and the drivers page.
    'bridge.word.depreciation.up': "amortyzacja doliczona {amount}",
    'bridge.word.depreciation.down': "amortyzacja odjęta {amount}",
    'bridge.word.provisions.up': "rezerwy doliczone {amount}",
    'bridge.word.provisions.down': "rezerwy rozwiązane {amount}",
    'bridge.word.unrealisedExchange.up': "niezrealizowane straty kursowe doliczone {amount}",
    'bridge.word.unrealisedExchange.down': "niezrealizowane zyski kursowe odjęte {amount}",
    'bridge.word.unrealisedExchangeOnCash.up': "niezrealizowane straty kursowe na gotówce doliczone {amount}",
    'bridge.word.unrealisedExchangeOnCash.down': "niezrealizowane zyski kursowe na gotówce odjęte {amount}",
    'bridge.word.realisedExchange.up': "straty kursowe na kredytach i inwestycjach doliczone {amount}",
    'bridge.word.realisedExchange.down': "zyski kursowe na kredytach i inwestycjach odjęte {amount}",
    'bridge.word.realisedExchangeOnCash.up': "zrealizowane straty kursowe na gotówce doliczone {amount}",
    'bridge.word.realisedExchangeOnCash.down': "zrealizowane zyski kursowe na gotówce odjęte {amount}",
    'bridge.word.disposalGainLoss.up': "strata na sprzedaży aktywów doliczona {amount}",
    'bridge.word.disposalGainLoss.down': "zysk na sprzedaży aktywów odjęty {amount}",
    'bridge.word.restrictedLongLivedContributions.up': "darowizny na aktywa trwałe doliczone {amount}",
    'bridge.word.restrictedLongLivedContributions.down': "darowizny na aktywa trwałe przeniesione do finansowania {amount}",
    'bridge.word.receivables.up': "klienci spłacili {amount}",
    'bridge.word.receivables.down': "klienci są winni {amount} więcej",
    'bridge.word.otherReceivables.up': "pozostałe należności i zaliczki spadły o {amount}",
    'bridge.word.otherReceivables.down': "pozostałe należności i zaliczki wzrosły o {amount}",
    'bridge.word.inventories.up': "zapasy spadły o {amount}",
    'bridge.word.inventories.down': "zapasy wzrosły o {amount}",
    'bridge.word.prepaid.up': "koszty opłacone z góry spadły o {amount}",
    'bridge.word.prepaid.down': "koszty opłacone z góry wzrosły o {amount}",
    'bridge.word.payables.up': "dostawcy czekali na {amount} więcej",
    'bridge.word.payables.down': "dostawcom spłacono {amount}",
    'bridge.word.taxes.up': "zobowiązania podatkowe wzrosły o {amount}",
    'bridge.word.taxes.down': "zobowiązania podatkowe spadły o {amount}",
    'bridge.word.employees.up': "pracownikom należało się {amount} więcej",
    'bridge.word.employees.down': "pracownikom spłacono {amount}",
    'bridge.word.accruals.up': "koszty do zapłacenia wzrosły o {amount}",
    'bridge.word.accruals.down': "koszty do zapłacenia spadły o {amount}",
    'bridge.word.otherPayables.up': "pozostałe zobowiązania wzrosły o {amount}",
    'bridge.word.otherPayables.down': "pozostałe zobowiązania spadły o {amount}",
    'bridge.word.temporary.up': "konta bilansu otwarcia dały {amount}",
    'bridge.word.temporary.down': "konta bilansu otwarcia zabrały {amount}",
    'bridge.word.fixedAssets.up': "gotówka odzyskana ze środków trwałych {amount}",
    'bridge.word.fixedAssets.down': "zakup środków trwałych {amount}",
    'bridge.word.fixedAssetDisposals.up': "sprzedaż aktywów za {amount}",
    'bridge.word.fixedAssetDisposals.down': "koszt sprzedaży aktywów {amount}",
    'bridge.word.investments.up': "odzyskane inwestycje {amount}",
    'bridge.word.investments.down': "nowe inwestycje {amount}",
    'bridge.word.loansGiven.up': "spłacone udzielone pożyczki {amount}",
    'bridge.word.loansGiven.down': "udzielone pożyczki {amount}",
    'bridge.word.restrictedLongLivedReceipts.up': "otrzymane darowizny na aktywa trwałe {amount}",
    'bridge.word.restrictedLongLivedReceipts.down': "zwrócone darowizny na aktywa trwałe {amount}",
    'bridge.word.borrowings.up': "zaciągnięte kredyty {amount}",
    'bridge.word.borrowings.down': "spłacone kredyty {amount}",
    'bridge.word.ownerContributions.up': "wpłaty właścicieli {amount}",
    'bridge.word.ownerContributions.down': "kapitał zwrócony właścicielom {amount}",
    'bridge.word.distributions.up': "zwrócone wypłaty {amount}",
    'bridge.word.distributions.down': "wypłaty dla właścicieli {amount}",
    'bridge.word.otherEquity.up': "inne ruchy kapitału wniosły {amount}",
    'bridge.word.otherEquity.down': "inne ruchy kapitału zabrały {amount}",
    'bridge.word.exchangeEffect.up': "kursy walut zwiększyły gotówkę o {amount}",
    'bridge.word.exchangeEffect.down': "kursy walut zmniejszyły gotówkę o {amount}",
    'nav.why': "Dlaczego liczba się zmieniła",
    'why.title': "Dlaczego zmieniło się: {subject}?",
    'why.subject.totalIncome': "Przychody",
    'why.subject.totalExpense': "Koszty",
    'why.subject.netProfit': "Zysk netto",
    'why.name.from': "{subject} od {party}",
    'why.name.for': "{subject} dla {party}",
    'why.against.budget': "względem budżetu",
    'why.against.previousYear': "względem tego samego okresu rok wcześniej",
    'why.against.month': 'względem {month}',
    'why.against.previousPeriod': "względem poprzedniego okresu",
    'why.word.new': "nowe",
    'why.word.favourable': "korzystnie",
    'why.word.unfavourable': "niekorzystnie",
    'why.flag.new': "(nowe)",
    'why.flag.gone': "(brak)",
    'why.say.rose': "{name}: wzrost o {amount}{paren} {against}",
    'why.say.fell': "{name}: spadek o {amount}{paren} {against}",
    'why.say.same': "{name}: bez zmian {against}",
    'why.say.step': "{name}: {amount} gotówki w tym okresie",
    'why.say.withDrivers': "{head}: {drivers}.",
    'why.say.alone': "{head}.",
    'why.say.rest': "reszta {amount}",
    'why.say.notExplained': "{name}: zmiana o {amount}{percent}, {under}, więc jej nie wyjaśniamy.",
    'why.say.sameNotExplained': "{name}: bez zmian {against}, więc nie ma czego wyjaśniać.",
    'why.say.noComparison': "{name}: w tych księgach nie ma wcześniejszego roku do porównania.",
    'why.under.percent': "poniżej progu {percent}%",
    'why.under.amount': "poniżej progu kwoty {amount}",
    'why.under.both': "poniżej progu {percent}% i progu kwoty {amount}",
    'why.rule.sentence': "Wyjaśniamy zmianę, gdy wynosi co najmniej {percent}% i co najmniej {amount} {currency} ({why}).",
    'why.rule.income': "{share}% przychodów tego okresu",
    'why.rule.expense': "{share}% kosztów tego okresu",
    'why.rule.floor': "próg minimalny dla {currency}",
    'why.rule.title': "Które zmiany wyjaśniamy",
    'why.noKey.party': "bez kontrahenta",
    'why.noKey.costCenter': "bez centrum kosztów",
    'why.noKey.project': "bez projektu",
    'why.statementMoves': "przeniesione przez rachunek",
    'why.remainder.notFromItemLines': "spoza pozycji faktur",
    'why.remainder.notFromStockMoves': "spoza ruchów magazynowych",
    'why.pv.more': "{amount} z większej sprzedaży",
    'why.pv.fewer': "{amount} z mniejszej sprzedaży",
    'why.pv.higher': "{amount} z wyższej ceny",
    'why.pv.lower': "{amount} z niższej ceny",
    'why.pv.priceOnly': "{amount} z ceny, bez ilości w okresie bazowym",
    'why.pv.note': "Wolumen wyceniamy po wcześniejszej cenie, a cenę na wolumenie tego okresu; bez osobnego efektu struktury.",
    'why.pv.totalNew': "w tym nowe produkty {amount}",
    'why.pv.totalGone': "w tym produkty już niesprzedawane {amount}",
    'why.splitBy': "Podział według",
    'why.dimension.account': "Konto",
    'why.dimension.party': "Klient lub dostawca",
    'why.dimension.costCenter': "Centrum kosztów",
    'why.dimension.project': "Projekt",
    'why.dimension.document': "Dokument",
    'why.dimension.item': "Produkt",
    'why.col.now': "Teraz",
    'why.col.before': "Wcześniej",
    'why.col.actual': "Wykonanie",
    'why.col.budget': "Budżet",
    'why.col.change': "Zmiana",
    'why.col.percent': "%",
    'why.col.volume': "Wolumen",
    'why.col.price': "Cena",
    'why.rest': "Reszta ({count})",
    'why.restLess': "Pokaż mniej",
    'why.restShow': "Pokaż resztę",
    'why.more': "Pozostałe wiersze: {count}. Pobierz CSV, aby zobaczyć wszystkie.",
    'why.total': "Razem",
    'why.upsDowns': "Wzrosty {ups} · spadki {downs}",
    'why.drivers': "Co to spowodowało",
    'why.showAnyway': "Pokaż czynniki mimo to",
    'why.empty': "Nic się tu nie zmieniło w żadnym z okresów.",
    'why.emptyStatus': "Brak czynników: nic się nie zmieniło.",
    'why.narrow': "Zawęź do {label}",
    'why.openDocument': "Otwórz {label}",
    'why.base.previousPeriod': "Względem poprzedniego okresu, {from} – {to}",
    'why.base.previousYear': "Względem tego samego okresu rok wcześniej, {from} – {to}",
    'why.base.budget': "Względem budżetu {budget}",
    'why.base.none': "Brak wcześniejszego okresu do porównania",
    'why.range': "{from} – {to}",
    'why.trail': "Gdzie jesteś",
    'why.trail.documents': "dokumenty",
    'why.changeLink': "Dlaczego zmieniło się: {subject}, {amount}",
    'why.compareHint': "Włącz porównanie, aby zobaczyć, co się zmieniło i dlaczego.",
    'why.changeHidden': "Bez kolumny Zmiana przy filtrze centrum kosztów lub projektu albo z zapisami zamknięcia: wyjaśnienie zmiany czyta całe konto.",
    'why.stepLink': "dlaczego?",
    'why.stepLinkLabel': "Dlaczego zmieniła się gotówka: {step}, {amount}",
    'why.budgetLinkLabel': "Dlaczego {account} różni się od budżetu: {amount}",
    'bridge.tabs': "Co pokazuje strona",
    'bridge.tab.statement': "Rachunek",
    'bridge.tab.bridge': "Od zysku do gotówki",
    'bridge.col.step': "Krok",
    'bridge.col.amount': "Wpływ na gotówkę",
    'bridge.accounts': "Konta",
    'bridge.say.notTied': "Rachunek przepływów pieniężnych się nie bilansuje (różnica {difference}), więc te kroki nie wyjaśniają całej gotówki.",
    'bridge.say.profit': "Zysk wyniósł {amount}",
    'bridge.say.loss': "Strata wyniosła {amount}",
    'bridge.say.netAssetsSame': "Aktywa netto się nie zmieniły",
    'bridge.say.netAssetsFell': "Aktywa netto spadły o {amount}",
    'bridge.say.netAssetsGrew': "Aktywa netto wzrosły o {amount}",
    'bridge.say.cashSame': "a gotówka się nie zmieniła",
    'bridge.say.cashFellBut': "ale gotówka spadła o {amount}",
    'bridge.say.cashFellAnd': "a gotówka spadła o {amount}",
    'bridge.say.cashRoseBut': "ale gotówka wzrosła o {amount}",
    'bridge.say.cashRoseAnd': "a gotówka wzrosła o {amount}",
    'bridge.say.head': "{profit}, {cash}",
    'bridge.say.steps': ": {steps}",
    'bridge.say.end': ".",
    'bridge.say.rest': "pozostałe kroki razem {amount}",
    'bridge.say.label': "{label}: {amount}",
    'bridge.stepsBroken': "Kroki nie sumują się do zmiany gotówki: różnica wynosi {difference}.",
    'bridge.startDiffers': "Księgi zaczynają się w tym okresie, więc zysk tutaj pochodzi z rachunku przepływów, {start}, bez tego, co wnosi bilans otwarcia; rachunek zysków i strat pokazuje {pl}.",
    'bridge.vn.note': "B03 zaczyna od zysku przed opodatkowaniem (kod 01), a nie od zysku netto, i pokazuje zapłacony podatek dochodowy od osób prawnych w osobnej pozycji (16 na B03-DNN). Pozycje kapitału obrotowego grupują konta według numerów: zobowiązania wobec dostawców i podatki, osobno w rachunku przepływów, mogą mieć jeden kod. Każdy kod to rachunek przepływów pieniężnych w innym układzie (21 do 36 pokazują gotówkę, która faktycznie przepłynęła); 50, 60, 61 i 70 to te same sumy.",
    'bridge.vn.link': "Zobacz {form} za te same daty",
    'cf.title': 'Rachunek przepływów pieniężnych',
    'cf.method':
      'Metoda pośrednia: od zysku, skorygowanego o pozycje niepieniężne, zyski i straty, których przepływy wykazano w działalności inwestycyjnej lub finansowej, oraz kapitał obrotowy.',
    'cf.line': 'Pozycja',
    'cf.operating': 'Działalność operacyjna',
    'cf.netProfit': 'Zysk okresu',
    'cf.operatingTotal': 'Przepływy pieniężne netto z działalności operacyjnej',
    'cf.investing': 'Działalność inwestycyjna',
    'cf.investingTotal':
      'Przepływy pieniężne netto z działalności inwestycyjnej',
    'cf.financing': 'Działalność finansowa',
    'cf.financingTotal': 'Przepływy pieniężne netto z działalności finansowej',
    'cf.unclassified': 'Niesklasyfikowane',
    'cf.unclassifiedTotal': 'Razem niesklasyfikowane',
    'cf.netCashFromActivities':
      'Przepływy pieniężne netto ze wszystkich działalności',
    'cf.exchangeEffect': 'Wpływ zmian kursów walut na środki pieniężne',
    'cf.netChange': 'Zmiana netto środków pieniężnych',
    'cf.openingCash': 'Środki pieniężne na początek',
    'cf.openingBalances': 'Wprowadzone salda otwarcia',
    'cf.closingCash': 'Środki pieniężne na koniec',
    'cf.line.depreciation': 'Amortyzacja',
    'cf.line.provisions': 'Rezerwy',
    'cf.line.unrealisedExchange': 'Niezrealizowane różnice kursowe',
    'cf.line.unrealisedExchangeOnCash':
      'Niezrealizowane różnice kursowe od środków pieniężnych',
    'cf.line.realisedExchange':
      'Zrealizowane różnice kursowe od kredytów, pożyczek i inwestycji',
    'cf.line.realisedExchangeOnCash':
      'Zrealizowane różnice kursowe od środków pieniężnych',
    'cf.line.disposalGainLoss': 'Zysk (strata) ze zbycia środków trwałych',
    'cf.line.restrictedLongLivedContributions':
      'Darowizny z ograniczeniem na aktywa trwałe',
    'cf.line.restrictedLongLivedReceipts':
      'Wpływy z darowizn z ograniczeniem na aktywa trwałe',
    'cf.line.receivables': 'Należności z tytułu dostaw',
    'cf.line.otherReceivables': 'Pozostałe należności, zaliczki i kaucje',
    'cf.line.inventories': 'Zapasy',
    'cf.line.prepaid': 'Rozliczenia międzyokresowe czynne',
    'cf.line.payables': 'Zobowiązania z tytułu dostaw',
    'cf.line.taxes': 'Podatki',
    'cf.line.employees': 'Zobowiązania wobec pracowników',
    'cf.line.accruals': 'Bierne rozliczenia międzyokresowe',
    'cf.line.otherPayables': 'Pozostałe zobowiązania',
    'cf.line.temporary': 'Konta przejściowe (bilans otwarcia)',
    'cf.line.fixedAssets': 'Rzeczowe aktywa trwałe',
    'cf.line.fixedAssetDisposals': 'Wpływy ze zbycia środków trwałych',
    'cf.line.investments': 'Inwestycje',
    'cf.line.loansGiven': 'Udzielone pożyczki i zaliczki',
    'cf.line.borrowings': 'Kredyty i pożyczki',
    'cf.line.ownerContributions': 'Wkłady właścicieli',
    'cf.line.distributions': 'Wypłaty i dywidendy',
    'cf.line.otherEquity': 'Pozostałe zmiany kapitału',
    'cf.basis.title': 'Jak sklasyfikowano pozycje',
    'cf.basis.chart': 'Plan kont: {chart}. Rachunki pieniężne: {cash}.',
    'cf.basis.accounts': 'Konta bilansowe i ich pozycje: {count}',
    'cf.basis.section': 'Sekcja i pozycja',
    'cf.basis.source': 'Sklasyfikowano według',
    'cf.basis.unclassified': 'Konta niesklasyfikowane: {count}',
    'cf.basis.entries':
      'Pominięte zapisy zamykające: {closing}. Pominięte zapisy przeszacowania: {revaluation}. Użyte ustawienia firmy: {settings}.',
    'cf.section.cash': 'Środki pieniężne',
    'cf.section.operating': 'Operacyjna',
    'cf.section.investing': 'Inwestycyjna',
    'cf.section.financing': 'Finansowa',
    'cf.section.unclassified': 'Niesklasyfikowane',
    'cf.source.company': 'Ustawienie firmy',
    'cf.source.chart': 'Plan kont',
    'cf.source.accountType': 'Typ konta',
    'cf.source.equity': 'Konto kapitału',
    'cf.source.equityRoot': 'W grupie kapitału',
    'cf.source.null': 'Niesklasyfikowane',
    'ce.title': 'Zestawienie zmian w kapitale własnym',
    'ce.movement': 'Zmiana',
    'ce.col.capital': 'Kapitał',
    'ce.col.sharePremium': 'Kapitał zapasowy z nadwyżki',
    'ce.col.otherEquity': 'Pozostały kapitał',
    'ce.col.retainedEarnings': 'Zyski zatrzymane',
    'ce.col.unclosedProfit': 'Zysk jeszcze niezamknięty',
    'ce.row.opening': 'Stan na początek',
    'ce.openingBroughtIn':
      'Stan na początek obejmuje salda otwarcia wprowadzone {date} ({entries}), gdy zaczynają się księgi.',
    'ce.row.profit': 'Zysk okresu',
    'ce.row.contributions': 'Wkłady właścicieli',
    'ce.row.distributions': 'Wypłaty i dywidendy',
    'ce.row.others': 'Pozostałe zmiany',
    'ce.row.profitClosed': 'Zysk przeniesiony do kapitału',
    'ce.row.closing': 'Stan na koniec',
    'ce.basis.title': 'Jak sklasyfikowano konta kapitału',
    'ce.basis.chart':
      'Plan kont: {chart}. Zapisy zamykające w okresie: {count}.',
    'ce.basis.accounts': 'Konta kapitału: {count}',
    'ce.basis.component': 'Składnik',
    'ce.basis.movement': 'Jego zmiany to',
    'ce.movementKind.contributions': 'Wkłady',
    'ce.movementKind.distributions': 'Wypłaty',
    'ce.movementKind.others': 'Pozostałe',
    'forms.title': 'Formularze ustawowe',
    'forms.none.title': 'Brak formularzy ustawowych dla tej firmy',
    'forms.none.what':
      'Pacioli ma formularze ustawowe dla firm w Wietnamie i Indiach oraz wiersze Form 990 dla amerykańskiej organizacji non-profit. Zestawienie obrotów i sald, Rachunek zysków i strat oraz Bilans znajdziesz w Raportach.',
    'forms.choose': 'Formularz',
    // issue 111 C2 (task vn11): the forms page's statements in VND.
    'forms.vnd.currency': 'Waluta',
    'forms.vnd.year': 'Rok obrotowy',
    'forms.vnd.noYear': 'Żaden rok obrotowy jeszcze się nie zakończył. Sprawozdania w VND są za cały zakończony rok; pierwszy kończy się {date}.',
    'forms.vnd.askTitle': 'Kursy do sprawozdań w VND, {start} – {end}',
    'forms.vnd.changeTitle': 'Zmień kursy za {start} – {end}',
    'forms.vnd.askIntro': 'Księgi są prowadzone w {from}. Podaj kursy roku raz: B01-DN, B02-DN i B03-DN tego roku korzystają z nich wszystkie. Możesz zapisać część teraz, a resztę później.',
    'forms.vnd.askOwner': 'Księgi są prowadzone w {from}. Właściciel podaje te kursy raz na rok; do tego czasu sprawozdań w VND nie da się pokazać. Brakuje jeszcze:',
    'forms.vnd.f.closingRate': 'Kurs na koniec roku, {end} (VND za {from})',
    'forms.vnd.f.averageRate': 'Średni kurs roku (VND za {from})',
    'forms.vnd.f.openingRate': 'Kurs na początek roku, z {start}, ostatniego dnia poprzedniego roku (VND za {from})',
    'forms.vnd.f.comparativeAverageRate': 'Średni kurs poprzedniego roku (VND za {from})',
    'forms.vnd.f.comparativeOpeningRate': 'Kurs na początek poprzedniego roku (VND za {from})',
    'forms.vnd.f.spotRates': 'Kurs z {date}, dnia zmiany kapitału (VND za {from})',
    'forms.vnd.f.equityAtStart': 'Konto {account} w VND na {date}',
    'forms.vnd.fromStatement': '(z bilansu za {start} – {end})',
    'forms.vnd.workedOutAbove': 'Zeszłoroczny bilans daje {worked}: o {gap} więcej niż zapisana kwota.',
    'forms.vnd.workedOutBelow': 'Zeszłoroczny bilans daje {worked}: o {gap} mniej niż zapisana kwota.',
    'forms.vnd.workedOutField': 'Wyliczone z bilansu za {start} – {end}: {dong}. Wpisz kwotę tylko, aby użyć innej.',
    'forms.vnd.chainStops': 'Nie wyliczono z zeszłorocznego bilansu: kursy za {start} – {end} są niepełne.',
    'forms.vnd.openYear': 'Otwórz {start} – {end}',
    'forms.vnd.line.workedOutAbove': '{account} na początek roku: użyto {used}; zeszłoroczny bilans daje {worked}, o {gap} więcej.',
    'forms.vnd.line.workedOutBelow': '{account} na początek roku: użyto {used}; zeszłoroczny bilans daje {worked}, o {gap} mniej.',
    'forms.vnd.line.fromStatement': 'Kapitał na początek roku wyliczono z bilansu za {start} – {end}.',
    'forms.vnd.fromYearBefore': '(zapisany dla poprzedniego roku)',
    'forms.vnd.savedOn': '(zapisany {date})',
    'forms.vnd.equityBooks': 'Księgi wykazują {usd} {from} na {date}.',
    'forms.vnd.equityStale': 'Zapisano wcześniej {dong} VND, gdy księgi wykazywały inną kwotę: podaj ją ponownie.',
    'forms.vnd.moved': 'Kapitał zmienił się o {usd} w dniu {date}.',
    'forms.vnd.read.rate': 'Odczytano {rate}: {usd} {from} = {dong} VND.',
    'forms.vnd.read.implied': 'Odczytano {dong} VND: {rate} VND za {from} wobec {usd} {from} w księgach.',
    'forms.vnd.read.dong': 'Odczytano {dong} VND.',
    'forms.vnd.r.twoWays': 'To można odczytać jako {grouped} albo {decimal}. Kwoty w VND są w pełnych đồng: wpisz {plain}.',
    'forms.vnd.r.empty': 'Wpisz kwotę w VND.',
    'forms.vnd.r.format': 'Nie da się odczytać tej kwoty. Wpisz ją jak {example}.',
    'forms.vnd.r.decimals': 'Kwoty w VND są w pełnych đồng, bez części dziesiętnej.',
    'forms.vnd.r.long': 'Najwyżej 15 cyfr.',
    'forms.vnd.doubt': '{rate} odbiega od pozostałych kursów roku. Brakuje cyfry albo jest o jedną za dużo?',
    'forms.vnd.earlier': 'Wcześniejsze kursy',
    'forms.vnd.earlierLine': '{what}: {value}, zapisany {date}',
    'forms.vnd.clearedValue': 'usunięty',
    'forms.vnd.changeNote': 'To, co wydrukowano już z kursami zapisanymi {date}, zachowuje stare kwoty. Zapis zmienia sprawozdania w VND od teraz.',
    'forms.vnd.save': 'Zapisz kursy',
    'forms.vnd.cancel': 'Anuluj',
    'forms.vnd.stillMissing.one': 'Po tym zapisie brakuje jeszcze {count}.',
    'forms.vnd.stillMissing.few': 'Po tym zapisie brakuje jeszcze {count}.',
    'forms.vnd.stillMissing.many': 'Po tym zapisie brakuje jeszcze {count}.',
    'forms.vnd.stillMissing.other': 'Po tym zapisie brakuje jeszcze {count}.',
    'forms.vnd.nothingMissing': 'Po tym zapisie niczego nie brakuje.',
    'forms.vnd.nothingTyped': 'Nie wpisano jeszcze żadnego kursu.',
    'forms.vnd.nothingChanged': 'Nic się nie zmieniło: to są już zapisane kursy.',
    'forms.vnd.saved': 'Kursy zapisane, zarejestrowane jako {id}.',
    'forms.vnd.change': 'Zmień kursy',
    'forms.vnd.header': 'Przedstawione w VND, przeliczone z ksiąg w {from}.',
    'forms.vnd.line.closingRate': 'Aktywa i zobowiązania: {rate}, kurs z {date}.',
    'forms.vnd.line.averageRate': 'Przychody i koszty: {rate}, średni kurs roku.',
    'forms.vnd.line.openingRate': 'Początek roku: {rate}, kurs z {date}.',
    'forms.vnd.line.comparativeAverageRate': 'Poprzedni rok: {rate}, jego średni kurs.',
    'forms.vnd.line.spotRates': 'Kapitał po kursie z dnia każdej zmiany: {list}.',
    'forms.vnd.line.equityAtStart': 'Kapitał na {date}: {list}.',
    'forms.vnd.line.saved': 'Kursy zapisane przez właściciela {date}.',
    'forms.vnd.line.savedReplacing': 'Kursy zapisane przez właściciela {date}, w miejsce kursów zapisanych {earlier}.',
    'forms.vnd.line.yearBefore': 'Kurs na początek roku i kursy porównawcze to kursy zapisane dla poprzedniego roku.',
    'forms.notApplies': 'nie dla tej firmy',
    // core2 r135 (issue 110): the interim statements.
    'forms.interim.periods': "Okresy tego roku obrotowego:",
    'forms.interim.period.Q1': "I kwartał",
    'forms.interim.period.Q2': "II kwartał",
    'forms.interim.period.Q3': "III kwartał",
    'forms.interim.period.Q4': "IV kwartał",
    'forms.interim.period.Q5': "V kwartał",
    'forms.interim.period.H1': "Pierwsze półrocze",
    'forms.interim.choosePeriod': "{form} to sprawozdanie śródroczne, za jeden kwartał roku obrotowego (także czwarty) lub za jego pierwsze półrocze. Wybierz jeden z okresów powyżej.",
    'forms.interim.reads': "Sprawozdanie śródroczne za {period}: {from} – {to}.",
    // v121 (issue 121): an opening inside the quarter that brings in the year's income and expense as one sum.
    'forms.interim.indeterminate': "Księgi zaczynają się {date} wpisem otwarcia, który wprowadza tegoroczne przychody i koszty do tego dnia jedną kwotą, więc Pacioli nie wie, ile z tego przypada na {period}. Kwoty za ten okres na tych kontach i sumy z nich liczone są pominięte (—), zamiast pokazane błędnie; dane od początku roku są pełne. Aby je mieć, wyjmij przychody i koszty z wpisu otwarcia {entries} z dnia {date}: te do końca poprzedniego kwartału wprowadź jako wpis otwarcia z datą {from}, a resztę jako wpisy z datami w tym okresie.",
    // core2 r136 (Product/UX r135 S4): the period mid-sentence.
    'forms.interim.periodIn.Q1': 'I kwartał',
    'forms.interim.periodIn.Q2': 'II kwartał',
    'forms.interim.periodIn.Q3': 'III kwartał',
    'forms.interim.periodIn.Q4': 'IV kwartał',
    'forms.interim.periodIn.Q5': "V kwartał",
    'forms.interim.periodIn.H1': 'pierwsze półrocze',
    // core2 r136b: the set, beside the form's Vietnamese name.
    'forms.interim.set.full': 'pełne',
    'forms.interim.set.condensed': 'skrócone',
    'forms.interim.reading.halfYearColumns': "Pytanie do Twojego księgowego: formularz ma kolumny kwartału i kolumny od początku roku. Za pierwsze półrocze Pacioli pokazuje obie pary, z tymi samymi sześcioma miesiącami. Jeśli wymaga tylko jednej pary, Pacioli usunie drugą.",
    'forms.interim.reading.total100': "Pytanie do Twojego księgowego: wydrukowany B01a-DN sumuje pozycję 100 (aktywa obrotowe) bez 160 (pozostałe aktywa obrotowe), a roczny B01-DN i skrócony B01b-DN ją obejmują. Pacioli ją uwzględnia, tak jak formularz roczny.",
    // core2 r137 (Product/UX r136b S3): r136's readings, in the page's words.
    'forms.interim.reading.financialAndOther': "Pytanie do Twojego księgowego: pozycja 31 skróconego B02b-DN to „przychody finansowe i pozostałe przychody”. Pacioli bierze razem pozycje 22 (przychody finansowe) i 31 (pozostałe przychody) z B02-DN.",
    'forms.interim.reading.reclassified62': "Pytanie do Twojego księgowego: pozycji 62 z B03b-DN (skutek przeklasyfikowania ekwiwalentów środków pieniężnych na koniec okresu) nie ma w rocznym B03-DN. Pacioli zostawia ją pustą: nie odróżnia ekwiwalentów środków pieniężnych od innych lokat.",
    'forms.interim.reading.numberingB09a': "Pytanie do Twojego księgowego: wydrukowany B09a-DN przechodzi od części IV do VI, bez części V. Pacioli zachowuje numerację jak na druku.",
    // core2 r137: a fiscal year, or the one before, not 12 months (Q-110-11).
    'forms.interim.reading.longYear': "Pytanie do Twojego księgowego: ten rok obrotowy albo poprzedni nie trwa 12 miesięcy (pierwszy rok może trwać do 15 miesięcy). Okólnik 99 liczy kwartały od pierwszego dnia roku, ale nie mówi, czym jest piąty kwartał ani z czym porównać kolumny poprzedniego roku. Pacioli liczy kwartały do końca roku i pomija dane poprzedniego roku tam, gdzie te dni należą do bieżącego roku.",
    'forms.otherType.tt99': '{form} to sprawozdanie według okólnika 99/2025, dla firmy tego typu. Typ tej firmy: {type}. Jej formularze są na liście.',
    'forms.otherType.tt58': '{form} to sprawozdanie według okólnika 58/2026, dla mikroprzedsiębiorstwa. Typ tej firmy: {type}. Jej formularze są na liście.',
    'forms.filing.unknown': 'Na ten rok nie ustawiono grupy podatkowej, więc nie wiadomo, czy się je składa: grupy 2 i 4 składają, 1 i 3 nie.',
    'forms.filing.none': 'Grupa podatkowa {group} go nie składa (okólnik 58/2026 art. 10 ust. 1 lit. b): przechowuje się je z księgami.',
    'forms.filing.due': 'Składane właściwemu organowi w ciągu 90 dni od końca roku obrotowego (grupy podatkowe 2 i 4, okólnik 58/2026 art. 10 ust. 1 lit. a): termin {date}.',
    'forms.fill.see': 'Zob. informację {note} ({what}).',
    'forms.earlierTypeLink': 'Odczytaj {from} – {to}',
    'forms.earlierTypeLine': 'Do {to} typem tej firmy był: {type}; jej sprawozdania za ten czas odczytuje się dla okresu kończącego się najpóźniej {to}.',
    'forms.noteName.VN-B09-DNN-VI': 'Informacja dodatkowa (B09-DNN) VI: informacje do rachunku zysków i strat',
    'forms.noteName.VN-B09-DNN-V13': 'Informacja dodatkowa (B09-DNN) V.13: uzgodnienie kapitału własnego',
    'forms.noteName.VN-B09-DNN-V11': 'Informacja dodatkowa (B09-DNN) V.11: kredyty, pożyczki i zobowiązania z tytułu leasingu finansowego',
    'forms.noteName.VN-B09-DNN-V10': 'Informacja dodatkowa (B09-DNN) V.10: podatki należne państwu',
    'forms.noteName.VN-B09-DNN-V01': 'Informacja dodatkowa (B09-DNN) V.1: środki pieniężne i ich ekwiwalenty',
    'forms.noteName.VN-B09-DNN-V02': 'Informacja dodatkowa (B09-DNN) V.2: inwestycje finansowe',
    'forms.noteName.VN-B09-DNN-V04': 'Informacja dodatkowa (B09-DNN) V.4: zapasy',
    'forms.noteName.VN-B09-DNN-V06': 'Informacja dodatkowa (B09-DNN) V.6: zmiany nieruchomości inwestycyjnych',
    'forms.noteName.VN-B09-DNN-V07': 'Informacja dodatkowa (B09-DNN) V.7: środki trwałe w budowie',
    'forms.noteName.VN-B09-DNN-V08': 'Informacja dodatkowa (B09-DNN) V.8: pozostałe aktywa',
    'forms.noteName.VN-B09-DNN-V12': 'Informacja dodatkowa (B09-DNN) V.12: rezerwy',
    'forms.noteName.VN-B09-DNN-V09': 'Informacja dodatkowa (B09-DNN) V.9: zobowiązania',
    'forms.noteName.VN-B09-DNN-V05': 'Informacja dodatkowa (B09-DNN) V.5: zmiany środków trwałych',
    'forms.noteName.VN-B09-DNN-V03': 'Informacja dodatkowa (B09-DNN) V.3: należności',
    'forms.noteName.VN-B09-DN-V01': 'Informacja dodatkowa (B09-DN) V.1: środki pieniężne i ich ekwiwalenty',
    'forms.noteName.VN-B09-DN-V02': 'Informacja dodatkowa (B09-DN) V.2: inwestycje finansowe',
    'forms.noteName.VN-B09-DN-V03': 'Informacja dodatkowa (B09-DN) V.3: należności od klientów',
    'forms.noteName.VN-B09-DN-V04': 'Informacja dodatkowa (B09-DN) V.4, V.5: pozostałe należności i niedobory',
    'forms.noteName.VN-B09-DN-V07': 'Informacja dodatkowa (B09-DN) V.7, V.8: zapasy i długoterminowe aktywa w toku',
    'forms.noteName.VN-B09-DN-V09': 'Informacja dodatkowa (B09-DN) V.9–V.11, V.13: zmiany środków trwałych i nieruchomości inwestycyjnych',
    'forms.noteName.VN-B09-DN-V12': 'Informacja dodatkowa (B09-DN) V.12.1: aktywa biologiczne, bez dojrzałych zwierząt gospodarskich',
    'forms.noteName.VN-B09-DN-V12B': 'Informacja dodatkowa (B09-DN) V.12.2: dojrzałe zwierzęta gospodarskie',
    'forms.noteName.VN-B09-DN-V14': 'Informacja dodatkowa (B09-DN) V.14, V.15: koszty do rozliczenia i pozostałe aktywa',
    'forms.noteName.VN-B09-DN-V16': 'Informacja dodatkowa (B09-DN) V.16: kredyty, pożyczki i zobowiązania z tytułu leasingu finansowego',
    'forms.noteName.VN-B09-DN-V17': 'Informacja dodatkowa (B09-DN) V.17: zobowiązania wobec dostawców',
    'forms.noteName.VN-B09-DN-V18': 'Informacja dodatkowa (B09-DN) V.18, V.20–V.22: dywidendy, koszty do zapłaty, pozostałe zobowiązania i przychody przyszłych okresów',
    'forms.noteName.VN-B09-DN-V19': 'Informacja dodatkowa (B09-DN) V.19: podatki należne państwu',
    'forms.noteName.VN-B09-DN-V23': 'Informacja dodatkowa (B09-DN) V.23, V.26: wyemitowane obligacje i podatek odroczony',
    'forms.noteName.VN-B09-DN-V25': 'Informacja dodatkowa (B09-DN) V.25: rezerwy',
    'forms.noteName.VN-B09-DN-V27': 'Informacja dodatkowa (B09-DN) V.27 a): uzgodnienie kapitału własnego',
    'forms.noteName.VN-B09-DN-V29': 'Informacja dodatkowa (B09-DN) V.29: różnice kursowe',
    'forms.noteName.VN-B09-DN-VII': 'Informacja dodatkowa (B09-DN) VII: informacje do rachunku zysków i strat',
    'forms.fill.prepares': 'Tę tabelę sporządza księgowy; Pacioli jeszcze jej nie wypełnia.',
    'forms.fill.writes': 'Tę informację pisze księgowy.',
    'forms.fill.term': 'Uzupełnia księgowy; Pacioli nie zna terminów płatności, więc kwota jest w części krótkoterminowej.',
    'forms.fill.overdue': 'Uzupełnia księgowy; Pacioli nie wyodrębnia tu długów przeterminowanych ani wątpliwych.',
    'forms.fill.deposits': 'Uzupełnia księgowy; Pacioli nie wyodrębnia lokat do 3 miesięcy.',
    'forms.fill.noAccount': 'Szczegóły uzupełnia księgowy; plan kont nie ma na to osobnego konta, więc kwota jest w sumie.',
    'forms.fill.interest': 'Uzupełnia księgowy na podstawie umów kredytowych; odsetki są na koncie 635.',
    'forms.fill.detail': 'Szczegóły uzupełnia księgowy; Pacioli podaje sumę.',
    'forms.fill.property': 'Uzupełnia księgowy; sprzedaż nieruchomości inwestycyjnych jest na kontach 511 i 632.',
    'forms.fill.taxOwed': 'Uzupełnia księgowy; podatek do zwrotu przez państwo jest w części a) ze znakiem minus.',
    'forms.fill.pledged': 'Uzupełnia księgowy; Pacioli nie zapisuje, co jest zastawione.',
    'forms.fill.stock': 'Uzupełnia księgowy; Pacioli nie ocenia stanu zapasów.',
    'forms.fill.impairment': 'Wypełnia księgowy; Pacioli nie mierzy utraty wartości.',
    'forms.fill.register': 'Uzupełnia księgowy na podstawie ewidencji środków trwałych.',
    'forms.fill.fairValue': 'Uzupełnia księgowy; Pacioli nie prowadzi wartości godziwych ani odzyskiwalnych.',
    'forms.fill.investmentProvision': 'Uzupełnia księgowy; konto 2292 obejmuje wszystkie inwestycje i jest w części c).',
    'forms.fill.debtProvision': 'Uzupełnia księgowy; konto 2293 obejmuje wszystkie należności.',
    'forms.fill.taxSetOff': 'Uzupełnia księgowy; Pacioli nie kompensuje podatku odroczonego.',
    'forms.fill.restrictedCash': 'Uzupełnia księgowy; Pacioli nie wydziela środków o ograniczonym dostępie, więc są w V.1.',
    'forms.fill.movedKind': 'Liczone jako zmniejszenie i zwiększenie; sprawdza księgowy.',
    'forms.fill.translation': 'Uzupełnia księgowy; Pacioli nie przelicza sprawozdań prowadzonych w innej walucie.',
    'forms.fill.related': 'Uzupełnia księgowy; Pacioli zna tylko podmioty powiązane oznaczone na potrzeby podatku i nie korzysta z nich tutaj.',
    'forms.tt132NotPrinted': 'Ten okres należy do roku obrotowego wciąż według okólnika 132/2018 (rozpoczętego przed 1 lipca 2026), więc Pacioli pokazuje sprawozdanie okólnika 58 na ekranie, ale go nie drukuje ani nie zapisuje do pliku: wydrukowane sprawozdanie okólnika 58 wyglądałoby na sporządzone według złego okólnika. Które sprawozdanie składa się za ten rok, to pytanie do Twojego księgowego.',
    'forms.refused': 'Serwer odrzucił to żądanie ({code}); niczego nie zapisano ani nie zmieniono.',
    'forms.otherType.tt133': '{form} to formularz według okólnika 133/2016, dla firmy tego typu. Typ tej firmy: {type}. Jej formularze są na liście.',
    'forms.otherType.noType': 'nieustawiony',
    'forms.otherType.household': '{form} to formularz według okólnika 133/2016, dla przedsiębiorstwa. Gospodarstwo domowe prowadzące działalność nim nie jest: prowadzi księgi według okólnika 152/2025 (S1a-HKD lub S2a-HKD), na własnej stronie.',
    'forms.hiddenChart.household': 'Gospodarstwo domowe prowadzące działalność nie jest przedsiębiorstwem, więc żaden formularz tutaj nie jest jego. Jego księgi (okólnik 152/2025) są na stronie Księgi i podatki gospodarstwa.',
    'forms.householdLink': 'Otwórz Księgi gospodarstwa',
    'forms.otherType.micro': '{form} to formularz według okólnika 133/2016. Mikroprzedsiębiorstwo prowadzi księgi i sprawozdania według okólnika 58/2026 (w roku obrotowym rozpoczętym przed 1 lipca 2026: okólnika 132/2018), zależnie od swojej grupy podatkowej.',
    'forms.hiddenChart.micro': 'Mikroprzedsiębiorstwo prowadzi księgi i sprawozdania według okólnika 58/2026, zależnie od swojej grupy podatkowej, więc formularze okólnika 133 nie są jego. Jego sprawozdania, B01-DNSN i B02-DNSN, są na liście poniżej (składają je grupy podatkowe 2 i 4).',
    'cit.hiddenChart.another': 'Podatek dochodowy od przedsiębiorstw nie jest tu odczytywany dla typu tej firmy: odczytuje się go z B02-DNN, formularza okólnika 133, który nie jest formularzem tej firmy.',
    'cit.hiddenChart.household': 'Gospodarstwo domowe prowadzące działalność nie rozlicza podatku dochodowego od przedsiębiorstw (03/TNDN ani kwartalnie): nie jest przedsiębiorstwem. Jego księgi i podatki są na stronie Księgi i podatki gospodarstwa.',
    'cit.hiddenChart.micro': 'Ta spółka jest teraz mikroprzedsiębiorstwem, więc ten rok nie jest odczytywany z B02-DNN. Podatek dochodowy mikroprzedsiębiorstwa jest odczytywany z jego sprawozdań według okólnika 58/2026 (B02-DNSN); rok obrotowy rozpoczęty przed 1 lipca 2026, z księgami według okólnika 132/2018, nie jest odczytywany.',
    'forms.booksLinkPlain': 'Otwórz Księgi rachunkowe',
    'forms.chooseOne': 'Wybierz formularz',
    'forms.asOf': 'Na dzień',
    'forms.preview':
      'Wersja wstępna, wymaga lokalnej weryfikacji: przed złożeniem sprawdź każdą kwotę z jej źródłem.',
    'forms.layoutNotes': 'Uwagi o wzorze formularza (po angielsku)',
    'forms.foundation990Lines': 'To są wiersze formularza 990, zachowane do wglądu. Fundacja prywatna składa zamiast niego formularz 990-PF; Pacioli nie przygotowuje jeszcze jego podsumowania.',
    'forms.col.line': 'Pozycja',
    'forms.col.code': 'Kod',
    'forms.col.note': 'Nota',
    'forms.col.trace': 'Skąd pochodzi',
    'forms.checkLines': 'Kontrole Pacioli, spoza drukowanego formularza',
    'forms.notesOf': 'Informacja dodatkowa ({form})',
    'forms.showTrace': 'Pokaż źródło',
    'forms.hideTrace': 'Ukryj',
    'forms.traceOf': 'Pozycja {code}: skąd pochodzi każda kwota',
    'forms.formula': '= {formula}',
    'forms.fromStatement': 'Z: {statement}, {path}: {value}',
    'forms.none': 'Niewypełnione: {reason}',
    'forms.noAccounts': 'Żadne konto nie ma tu kwoty.',
    'forms.term.prefixes': 'Konta {codes}',
    'forms.term.accounts': 'Konta {accounts}',
    'forms.term.rootTypes': 'Każde konto typu {types}',
    'forms.term.exclude': 'z wyjątkiem {codes}',
    'forms.term.byParty': 'według kontrahenta',
    'forms.term.subtracted': 'odjęte',
    'forms.measure.balance': 'saldo końcowe',
    'forms.measure.openingBalance': 'saldo początkowe',
    'forms.measure.movement': 'obroty (Wn − Ma)',
    'forms.measure.debitMovement': 'obroty Wn w okresie',
    'forms.measure.creditMovement': 'obroty Ma w okresie',
    'forms.side.debit': 'tylko salda Wn',
    'forms.side.credit': 'tylko salda Ma',
    'forms.statement.profitAndLoss': 'rachunek zysków i strat',
    'forms.statement.balanceSheet': 'bilans',
    'forms.statement.cashFlow': 'rachunek przepływów pieniężnych',
    'forms.statement.changesInEquity': 'zestawienie zmian w kapitale',
    'forms.coverage.title': 'Pokrycie planu kont',
    'forms.coverage.ok':
      'Każde konto należy do jednej pozycji, raz, po obu stronach, i nic z kwotą nie zostało pominięte.',
    'forms.coverage.unmapped': 'Konta bez pozycji: {count}',
    'forms.coverage.overlapping':
      'Konta w dwóch pozycjach po tej samej stronie: {count}',
    'forms.coverage.oneSided': 'Konta ujęte tylko po jednej stronie: {count}',
    'forms.coverage.leftOut': 'Kwoty pominięte w formularzu: {count}',
    'tax.title': 'Szablony podatków',
    'tax.none.title': 'Nie ma jeszcze szablonów podatków',
    'tax.tillItems':
      'Kasa nie może jeszcze sprzedawać tych pozycji: ich podatek jest dla zakupów. Poproś agenta o poprawienie podatku każdej pozycji (update_item):',
    'tax.none.what':
      'Szablon podatku wskazuje konto i stawkę podatku, aby pozycje faktur mogły go naliczać. Aby dodać szablon, poproś swojego agenta: podaj podatek, jego stawkę i konto, na które trafia.',
    'tax.intro':
      'Szablony podatków podawane w pozycjach faktur: konto i stawka każdego wiersza, gdzie szablon jest używany, i jego zmiany. Tutaj tylko do odczytu.',
    'tax.intro.owner': 'Stawki podatku używane w pozycjach faktur, gdzie każda jest używana i jak się zmieniała. Tutaj tylko do odczytu.',
    'tax.total': 'Razem {rate}',
    'tax.frozen': 'Zamrożony: użyty w zaksięgowanym dokumencie',
    'tax.reserved': 'Nazwa zastrzeżona',
    'tax.usedBy': 'Dokumenty z nim: {count} (pozycje: {lines})',
    'tax.defaultFor': 'Domyślny dla towarów: {count}',
    'tax.show': 'Gdzie użyty i historia',
    'tax.hide': 'Ukryj',
    'tax.usedByTitle': 'Używany przez',
    'tax.history': 'Historia',
    'tax.noHistory': 'Brak zapisanych zmian (szablon utworzony z firmą).',
    'tax.kind.TaxTemplateAdded': 'Dodano:',
    'tax.kind.TaxTemplateChanged': 'Zmieniono:',
    'tax.status.draft': 'szkic',
    'tax.status.posted': 'zaksięgowany',
    'tax.status.cancelled': 'anulowany',
    'tax.status.missing': 'brak',
    'contacts.title': 'Kontakty i leady',
    'contacts.tab.contacts': 'Kontakty',
    'contacts.tab.leads': 'Leady',
    'contacts.party': 'Klient lub dostawca',
    'contacts.companyOnly': 'Tylko firma',
    'contacts.company': 'Firma, jak drukują ją dokumenty',
    'contacts.role.Customer': 'Klient',
    'contacts.role.Supplier': 'Dostawca',
    'contacts.role.Both': 'Klient i dostawca',
    'contacts.email': 'E-mail',
    'contacts.phone': 'Telefon',
    'contacts.mobile': 'Komórka',
    'contacts.address': 'Adres',
    'contacts.historyOf': 'Zmiany kontaktów: {name}',
    'contacts.historyCompany': 'Zmiany kontaktów firmy',
    'contacts.noHistory': 'Brak zapisanych zmian.',
    'contacts.leadStatus': 'Status',
    'contacts.noLeads': 'Brak leadów.',
    'contacts.leadCount.one': '{count} lead',
    'contacts.leadCount.few': '{count} leady',
    'contacts.leadCount.many': '{count} leadów',
    'contacts.leadCount.other': '{count} leada',
    'contacts.lead': 'Lead',
    'contacts.customer': 'Utworzony klient',
    'contacts.notCustomer': 'Jeszcze nie klient',
    'lead.status.Open': 'Otwarty',
    'lead.status.Replied': 'Odpowiedział',
    'lead.status.Interested': 'Zainteresowany',
    'lead.status.Opportunity': 'Szansa',
    'lead.status.Quotation': 'Oferta',
    'lead.status.DonotContact': 'Nie kontaktować',
    'lead.status.Converted': 'Przekształcony w klienta',
    // r16: printing (#6), the signed unit (#51), a form that does not tie.
    'print.send': 'Drukuj (PDF)',
    'print.draft': 'Drukuj szkic (PDF, oznaczony DRAFT)',
    'print.saved.one':
      'Zapisano {file} ({count} strona). Serwer niczego nie przechowuje.',
    'print.saved.few':
      'Zapisano {file} ({count} strony). Serwer niczego nie przechowuje.',
    'print.saved.many':
      'Zapisano {file} ({count} stron). Serwer niczego nie przechowuje.',
    'print.saved.other':
      'Zapisano {file} ({count} strony). Serwer niczego nie przechowuje.',
    'print.savedDraft.one':
      'Zapisano {file} ({count} strona), oznaczony DRAFT: nie jest zaksięgowany.',
    'print.savedDraft.few':
      'Zapisano {file} ({count} strony), oznaczony DRAFT: nie jest zaksięgowany.',
    'print.savedDraft.many':
      'Zapisano {file} ({count} stron), oznaczony DRAFT: nie jest zaksięgowany.',
    'print.savedDraft.other':
      'Zapisano {file} ({count} strony), oznaczony DRAFT: nie jest zaksięgowany.',
    'print.fontMissing':
      'Nie wydrukowano: dokument zawiera znaki, których wbudowana czcionka nie pokazuje ({characters}). Dodaj czcionkę {font} do folderu {folder} i drukuj ponownie. PDF nigdy nie powstaje z pustymi polami.',
    'print.failed': 'Nie wydrukowano: {message}',
    'print.bad':
      'Nie wydrukowano: otrzymany plik nie jest kompletnym PDF. Spróbuj ponownie.',
    // issue 120 SG6 (Product/UX S2-1): under the done line, what a
    // Singapore tax invoice still lacks; {lines} as the page lists them.
    'print.sgLacks.lead':
      'Zanim ją wyślesz: tej fakturze (Tax Invoice) brakuje tego, czego wymaga IRAS:',
    'print.sgLacks.leadCredit':
      'Zanim ją wyślesz: tej fakturze korygującej brakuje tego, czego wymaga IRAS:',
    'print.sgLacks.companyAddress':
      'Adresu firmy. Agent może go dodać; potem wydrukuj ponownie.',
    'print.sgLacks.partyAddress':
      'Adresu klienta ({party}). Agent może go dodać; potem wydrukuj ponownie.',
    // A posted invoice keeps the addresses it was posted with (issue 50).
    'print.sgLacks.companyAddressFixed':
      'Adresu firmy. Ta faktura została zaksięgowana bez niego i zachowuje adresy z chwili zaksięgowania. Agent może dodać adres dla kolejnych faktur, a tę skorygować fakturą korygującą i nową fakturą, do zatwierdzenia przez właściciela.',
    'print.sgLacks.partyAddressFixed':
      'Adresu klienta ({party}). Ta faktura została zaksięgowana bez niego i zachowuje adresy z chwili zaksięgowania. Agent może dodać adres dla kolejnych faktur, a tę skorygować fakturą korygującą i nową fakturą, do zatwierdzenia przez właściciela.',
    // A posted credit note keeps them too: corrected through the accountant.
    'print.sgLacks.companyAddressFixedCredit':
      'Adresu firmy. Ta faktura korygująca została zaksięgowana bez niego i zachowuje adresy z chwili zaksięgowania. Agent może dodać adres dla kolejnych dokumentów; zapytaj księgowego, jak poprawić tę fakturę korygującą.',
    'print.sgLacks.partyAddressFixedCredit':
      'Adresu klienta ({party}). Ta faktura korygująca została zaksięgowana bez niego i zachowuje adresy z chwili zaksięgowania. Agent może dodać adres dla kolejnych dokumentów; zapytaj księgowego, jak poprawić tę fakturę korygującą.',
    // Issue 120 SG9a part 2: an SRCA-S invoice's customer has no GST number.
    'print.sgLacks.partyGstNumber':
      'Numeru rejestracyjnego GST klienta ({party}). IRAS wymaga go na fakturze (Tax Invoice) objętej rozliczeniem przez nabywcę. Agent może go dodać; potem wydrukuj ponownie.',
    // Issue 120 L26: a posted document the owner's confirm page lists.
    'print.sgLacks.partyGstNumberConfirm':
      'Numeru rejestracyjnego GST klienta ({party}). IRAS wymaga go na fakturze (Tax Invoice) objętej rozliczeniem przez nabywcę. Agent może go dodać; potem wydrukuj ponownie. Albo właściciel potwierdzi numer na podstawie oryginalnego dokumentu na stronie „Potwierdź UEN na starszych fakturach”.',
    'print.sgLacks.partyGstNumberConfirmOwner':
      'Numeru rejestracyjnego GST klienta ({party}). IRAS wymaga go na fakturze (Tax Invoice) objętej rozliczeniem przez nabywcę. Agent może go dodać; potem wydrukuj ponownie. Albo potwierdź numer samodzielnie na podstawie oryginalnego dokumentu.',
    'print.sgLacks.uncodedPosted.one':
      'Kodu GST w wierszu {lines}, więc jego GST pokazuje „—”. Zaksięgowanej faktury nie można edytować: agent może ją skorygować fakturą korygującą i nową fakturą, do zatwierdzenia przez właściciela.',
    'print.sgLacks.uncodedPosted.few':
      'Kodu GST w wierszach {lines}, więc ich GST pokazuje „—”. Zaksięgowanej faktury nie można edytować: agent może ją skorygować fakturą korygującą i nową fakturą, do zatwierdzenia przez właściciela.',
    'print.sgLacks.uncodedPosted.many':
      'Kodu GST w wierszach {lines}, więc ich GST pokazuje „—”. Zaksięgowanej faktury nie można edytować: agent może ją skorygować fakturą korygującą i nową fakturą, do zatwierdzenia przez właściciela.',
    'print.sgLacks.uncodedPosted.other':
      'Kodu GST w wierszach {lines}, więc ich GST pokazuje „—”. Zaksięgowanej faktury nie można edytować: agent może ją skorygować fakturą korygującą i nową fakturą, do zatwierdzenia przez właściciela.',
    'print.sgLacks.uncodedDraft.one':
      'Kodu GST w wierszu {lines}: nadaj go przed zaksięgowaniem faktury.',
    'print.sgLacks.uncodedDraft.few':
      'Kodu GST w wierszach {lines}: nadaj je przed zaksięgowaniem faktury.',
    'print.sgLacks.uncodedDraft.many':
      'Kodu GST w wierszach {lines}: nadaj je przed zaksięgowaniem faktury.',
    'print.sgLacks.uncodedDraft.other':
      'Kodu GST w wierszach {lines}: nadaj je przed zaksięgowaniem faktury.',
    'print.sgLacks.reason':
      'Przyczyny korekty. Ta faktura korygująca została zapisana, zanim Pacioli zaczął o nią pytać, więc podaj ją na fakturze przed wysłaniem.',
    'print.sgLacks.gstBeforeDiscount':
      'GST od ceny po rabacie. Ta faktura została zapisana, zanim Pacioli to sprawdzał, a jej GST obliczono przed rabatem. Zapytaj księgowego, jak to skorygować.',
    // A credit note: the invoice it credits was saved before the check.
    'print.sgLacks.gstBeforeDiscountCredit':
      'GST od ceny po rabacie. Korygowana faktura została zapisana, zanim Pacioli to sprawdzał, a jej GST obliczono przed rabatem. Zapytaj księgowego, jak to skorygować.',
    // issue 120 SG6b-2 (Product/UX Q4, Q5, Q6, S3-3): the page's two
    // prints of a Singapore tax invoice; the first is named only when both
    // show. After the simplified print, its own lead; after the full one,
    // the way out when only the customer's address is lacking.
    'print.sgFull': 'Drukuj fakturę (Tax Invoice, PDF)',
    'print.sgSimplified': 'Drukuj uproszczoną fakturę (Simplified Tax Invoice)',
    'print.sgLacks.leadSimplified':
      'Zanim ją przekażesz: tej uproszczonej fakturze (Simplified Tax Invoice) brakuje tego, czego wymaga IRAS:',
    'print.sgLacks.simplifiedWayOut':
      'Uproszczona faktura (Simplified Tax Invoice) nie wymaga adresu klienta: przycisk „Drukuj uproszczoną fakturę” wydrukuje ją od razu.',
    'unit.lineStock': '{quantity} po {rate} w jednostce magazynowej',
    'forms.tie.title':
      'Ten formularz się nie zgadza: sprawdź kwoty przed złożeniem.',
    'forms.tie.line':
      '{column}: pozycja {left} wynosi {leftAmount}, a pozycja {right} {rightAmount}, różnica {difference}.',
    'forms.tie.missing': 'Ta nota pomija konto z kwotą: sprawdź ją przed złożeniem.',
    'forms.loansMade.counted': '{account} jest liczone jako udzielone pożyczki, w pozostałych należnościach ({line}). Część długoterminową wydziela księgowy.',
    'forms.loansMade.stays': '{account} pozostaje w inwestycjach utrzymywanych do terminu wymagalności ({line}), bo nazwa nie mówi, że to pożyczki. Jeśli to pożyczki, księgowy przenosi je do pozostałych należności ({receivables}).',
    'forms.tie.seeLeftOut': 'Zobacz kwoty pominięte w formularzu ({count})',
    'forms.tie.seeCoverage': 'Zobacz raport pokrycia',
    // r17: source files (#36).
    'sources.title': 'Pliki źródłowe',
    'sources.signed':
      'Te pliki są częścią tego, co zatwierdzasz: podpisano je z wnioskiem, a dodanie, zamiana lub usunięcie pliku unieważnia zatwierdzenie.',
    'sources.unsigned':
      'Pliki dołączone teraz do szkicu. Ten wniosek powstał, zanim pliki były podpisywane, więc nie są częścią tego, co zatwierdza.',
    // r27: a stale approval's files, approved and current side by side.
    'sources.changedSince':
      'Pliki szkicu zmieniły się od wniosku, więc to zatwierdzenie jest nieaktualne. Każdy zmieniony plik jest pokazany dwa razy: plik zatwierdzony, podpisany z wnioskiem, i bieżący, ze szkicu.',
    'sources.unchanged': 'Bez zmian od wniosku',
    'sources.changedFiles': 'Zmienione od wniosku',
    'sources.approvedFile': 'Plik zatwierdzony',
    'sources.currentFile': 'Plik bieżący',
    'sources.noneApproved': 'Brak: dodany po wniosku.',
    'sources.noneCurrent': 'Brak: usunięty ze szkicu po wniosku.',
    'sources.notSigned': 'Niepodpisany',
    'sources.notServed':
      'Tej wersji nie ma już w szkicu, a wniosek, który ją podpisał, nie może już zaksięgować (odrzucony, zastąpiony lub wygasły), więc serwer już jej nie udostępnia.',
    'sources.state.approved':
      'Plik zatwierdzony: wersja podpisana z wnioskiem, przechowywana, dopóki wniosek może zaksięgować.',
    'sources.state.attached': 'Plik bieżący: wersja obecnie w szkicu.',
    'sources.view': 'Pokaż',
    'sources.save': 'Zapisz',
    'sources.close': 'Zamknij',
    'sources.failed': 'Nie otwarto: {message}',
    'sources.fileChanged':
      'Zapisany plik nie zgadza się już ze swoim skrótem, więc nie jest pokazany. Powiadom osobę prowadzącą serwer; nie zatwierdzaj na jego podstawie.',
    'sources.hashMismatch':
      'Otrzymany plik nie zgadza się ze skrótem, więc nie jest pokazany.',
    'sources.attached': 'Dołączono: {note}',
    'sources.attachedAt': 'Dołączono {at}: {note}',
    'sources.attachedBy': 'Dołączono przez {who}: {reason}',
    'sources.attachedAtBy': 'Dołączono {at} przez {who}: {reason}',
    'sources.removed': 'Usunięte pliki: {count}',
    'sources.size.b': 'bajtów',
    'sources.size.kb': 'KB',
    'sources.size.mb': 'MB',
    // r18: the company setup page (#25).
    'setup.title': 'Załóż firmę',
    'setup.intro':
      'Pacioli nie ma jeszcze firmy. Załóż ją tutaj, jeden raz: kraj ustala walutę, plan kont i rok obrotowy, które możesz zmienić przed potwierdzeniem.',
    'setup.companyName': 'Nazwa firmy',
    'setup.country': 'Kraj',
    'setup.currency': 'Waluta',
    'setup.chart': 'Plan kont',
    // #89 v2 (Product/UX S3 2): under the chart field, for the United States.
    'setup.chartNonprofitHelp':
      'Nonprofit (net assets): dla organizacji 501(c)(3), np. charytatywnej. Aktywa netto zamiast kapitału własnego oraz Sprawozdanie z działalności i Sprawozdanie z sytuacji finansowej. Płace nie naliczają FUTA, którego organizacja 501(c)(3) nie płaci; inna organizacja 501(c) płaci FUTA i nie jest jeszcze obsługiwana. Planu kont nie można później zmienić.',
    'setup.fiscalYear': 'Rok obrotowy',
    'setup.who': 'Kto zakłada',
    'setup.token': 'Klucz zatwierdzającego',
    'setup.create': 'Załóż firmę…',
    'setup.confirm.title': 'Założyć tę firmę?',
    'setup.confirm.send': 'Tak, załóż',
    'setup.failed': 'Nie założono: {message}',
    'setup.noCurrency':
      'Ten kraj nie ma domyślnej waluty: podaj jej trzyliterowy kod.',
    'setup.issue.name': 'Podaj nazwę firmy.',
    'setup.issue.country': 'Wybierz kraj.',
    'setup.issue.currency': 'Trzyliterowy kod waluty, np. PLN.',
    'setup.issue.currencyWithdrawnEuro':
      'Waluta {code} nie jest już w użyciu: {country} używa euro (EUR) od 1 stycznia {year} r. Wybierz EUR.',
    // issue 168 (task cur2, piece 2): a company kept in a currency no longer in use.
    'currencyWithdrawn.title': 'Księgi tej firmy są prowadzone w walucie, która wyszła z użycia',
    'currencyWithdrawn.euroNow': 'Ta firma prowadzi księgi w walucie {code}. Od 1 stycznia {year} r. {country} używa euro, więc wszystko od tego dnia trzeba księgować w euro. Pacioli nie zmienia waluty firmy: załóż firmę w euro i zapytaj księgowego, jak przenieść do niej rok {year}.',
    'currencyWithdrawn.euro': 'Ta firma prowadzi księgi w walucie {code}; od 1 stycznia {year} r. w kraju {country} obowiązuje euro. Pacioli nie zmienia waluty firmy: zapytaj księgowego, jak przenieść te księgi do firmy w euro.',
    'currencyWithdrawn.replaced': 'Ta firma prowadzi księgi w walucie {code}, wycofanej z obiegu ({since}); {country} używa teraz {replacement}. Pacioli nie zmienia waluty firmy: zapytaj księgowego, jak przenieść te księgi do firmy w walucie {replacement}.',
    'currencyWithdrawn.newCompany': 'Załóż firmę w euro',
    'currencyWithdrawn.dismiss': 'Ukryj',
    'setup.issue.currencyWithdrawn':
      'Walutę {code} wycofano z obiegu ({since}), a {country} używa teraz {replacement}. Wybierz {replacement}.',
    'setup.issue.currencyUnknown':
      '{code} to waluta, której ta konfiguracja nie zna. Podaj trzyliterowy kod jednego z oferowanych krajów, np. VND lub USD.',
    'setup.issue.currencyRequired':
      '{country} nie ma własnej waluty. Podaj trzyliterowy kod.',
    'setup.issue.start': 'Podaj pierwszy dzień roku obrotowego.',
    'setup.issue.chart': 'Wybierz jeden z planów kont kraju.',
    'setup.issue.token': 'Podaj klucz zatwierdzającego.',
    'setup.refused.token': 'To nie jest klucz zatwierdzającego.',
    'setup.refused.agent': 'To klucz agenta: agenci nie zakładają firmy.',
    'setup.refused.exists':
      'Firma już istnieje: zakłada się ją raz. Zaloguj się.',
    'setup.refused.notConfigured':
      'Serwer nie ma ustawionego klucza zatwierdzającego; powiadom osobę, która go prowadzi.',
    'setup.refused.invalid': 'Serwer odrzucił pole.',
    'setup.countryHelp':
      'Kraj proponuje poniżej walutę, plan kont, rok obrotowy i format daty; trzy pierwsze można zmienić.',
    'setup.fiscalYearStart': 'Pierwszy dzień',
    'setup.fiscalYearEnd': 'Ostatni dzień',
    'setup.fiscalYearHelp':
      'Podaj jeden z dni: drugi uzupełni się sam, rok później.',
    'setup.dateFormat': 'Format daty',
    'setup.dateFormatHelp': 'Ustala go kraj; nie można go tu zmienić.',
    'setup.tokenHelp':
      'Zapisany klucz zatwierdzającego (jest też w pliku approver.token w folderze danych). Pozostaje tylko w tej karcie przeglądarki.',
    'setup.tokenFromAbove':
      'Uzupełniony kluczem pokazanym powyżej. Pozostaje tylko w tej karcie przeglądarki.',
    'setup.tokenShownElsewhere':
      'Klucz został już pokazany (na /setup lub przed przeładowaniem): podaj zapisany klucz.',
    'setup.confirm.what':
      'To tworzy księgi firmy: firmę, jej plan kont i rok obrotowy, jak poniżej. Robi się to raz.',
    'setup.issue.end':
      'Żaden roczny rok obrotowy nie kończy się tego dnia; podaj pierwszy dzień.',
    'setup.issue.saved':
      'Najpierw zapisz klucz zatwierdzającego, potem zaznacz pole.',
    'setup.refused.claim':
      'Najpierw pokaż klucz zatwierdzającego powyżej i zapisz go.',
    'setup.claim.title': 'Twój klucz zatwierdzającego',
    'setup.claim.once': 'Pacioli pokazuje go tylko raz.',
    'setup.claim.save':
      'Zapisz go w menedżerze haseł, zanim przejdziesz dalej.',
    'setup.claim.use':
      'Tworzysz nim firmę, a potem logujesz się i zatwierdzasz.',
    'setup.claim.never':
      'Nigdy nie dawaj go agentowi, nie wklejaj do czatu ani nie zapisuj tam, gdzie agent może go odczytać. Agent, który go ma, może zatwierdzić własną pracę.',
    'setup.claim.show': 'Pokaż mój klucz zatwierdzającego',
    'setup.claim.copy': 'Kopiuj',
    'setup.claim.copied': 'Skopiowano.',
    'setup.claim.copyFailed':
      'Nie udało się skopiować: zaznacz go i skopiuj samodzielnie.',
    'setup.claim.notAgain':
      'Ta strona nie pokaże go ponownie. Po przeładowaniu zniknie: podasz zapisany klucz.',
    'setup.claim.saved': 'Klucz jest zapisany w menedżerze haseł.',
    'setup.claim.shown':
      'Klucz zatwierdzającego został już pokazany. Podaj poniżej zapisany klucz.',
    'setup.claim.browserOnly':
      'Klucz pokazuje się tylko tej stronie, otwartej w przeglądarce na tym komputerze.',
    'setup.dateFormatExample': '{pattern} (np. {example})',
    'sources.pdf.prev': 'Poprzednia strona',
    'sources.pdf.next': 'Następna strona',
    'sources.pdf.page': 'Strona {n} z {count}',
    'sources.pdf.zoomIn': 'Powiększ',
    'sources.pdf.zoomOut': 'Pomniejsz',
    'sources.pdf.fit': 'Dopasuj do szerokości',
    'sources.pdf.loading': 'Otwieranie pliku PDF…',
    'sources.pdf.failed': 'Nie można odczytać tego pliku PDF.',
    'sources.pdf.unreadable':
      'Nie można wyświetlić tego pliku PDF: może być uszkodzony. Zapisz go, aby otworzyć w innym programie.',
    // r20: fixed assets (#37) and prepaid and deferred schedules (#38).
    'nav.closing': 'Zamknięcie',
    'nav.controlFindings': 'Ustalenia kontrolne',
    'nav.assets': 'Środki trwałe',
    'nav.schedules': 'Rozliczenia międzyokresowe',
    'tie.account': 'Konto',
    'tie.ledger': 'Księga główna',
    'tie.difference': 'Różnica',
    'assets.title': 'Ewidencja środków trwałych',
    'assets.intro':
      'Środki trwałe na dzień: wartość początkowa, umorzenie, wartość netto i uzgodnienie z księgą główną.',
    'assets.intro.owner': 'Rzeczy używane w firmie przez lata, na dany dzień: ile kosztowały, ile już odpisano, ile zostało i czy ta lista zgadza się z księgami.',
    'assets.asOf': 'Na dzień',
    'assets.none':
      'W tym widoku ewidencji na dzień {date} nie ma środków trwałych.',
    'assets.ties': 'Ewidencja zgadza się z księgą główną na dzień {date}.',
    'assets.noTie': 'Ewidencja nie zgadza się z księgą główną na dzień {date}.',
    'assets.noTieHelp':
      'Poniżej saldo każdego konta w księdze i w ewidencji oraz różnica: zwykle to zapis na koncie wprowadzony ręcznie, nie przez ewidencję.',
    'assets.asset': 'Środek trwały',
    'assets.inService': 'Przyjęty do używania',
    'assets.cost': 'Wartość początkowa',
    'assets.accumulated': 'Umorzenie',
    'assets.nbv': 'Wartość netto',
    'assets.life': 'Okres używania (mies.): {months}',
    'assets.opening':
      'Wprowadzony na dzień {date} z dotychczasowym umorzeniem {amount}; pozostało miesięcy: {months}.',
    'assets.disposed': 'Zbyty dnia {date}:',
    'assets.unposted': 'Amortyzacja do tego dnia niezaksięgowana: {amount}',
    'assets.totals': 'Razem',
    'assets.totalsHelp': 'Środki niezbyte',
    'assets.tie.title': 'Uzgodnienie z księgą główną',
    'assets.tie.register': 'Ewidencja',
    'assets.tie.asset': 'Konto wartości początkowej',
    'assets.tie.accumulated': 'Konto umorzenia',
    // Task fa4 (issue 246 round 4): accounts with a balance and no asset here.
    'assets.whyFor':
      'Dlaczego: {account}',
    'assets.unregistered.line.none':
      '{account}: w księdze jest {amount}, a na tym koncie nie zarejestrowano żadnego środka trwałego.',
    'assets.unregistered.line.later':
      '{account}: w księdze jest {amount}, a {asset} wchodzi do ewidencji {date}.',
    'assets.unregistered.line.laterSeveral':
      '{account}: w księdze jest {amount}, a zarejestrowane środki z tego konta wchodzą do ewidencji później, pierwszy {date}.',
    'assets.unregistered.line.credit':
      '{account}: w księdze jest saldo po stronie Ma {amount}, a na tym koncie nie zarejestrowano żadnego środka trwałego.',
    'assets.unregistered.line.wrongSide':
      '{account}: w księdze jest {amount} po niewłaściwej stronie.',
    'assets.unregistered.state.none':
      'Nie zgadza się: brak zarejestrowanego środka',
    'assets.unregistered.state.later':
      'Nie zgadza się: jeszcze nie w ewidencji',
    'assets.unregistered.state.wrongSide':
      'Nie zgadza się: saldo po niewłaściwej stronie',
    'assets.unregistered.help':
      'Poproś agenta o sprawdzenie tych kont i zarejestrowanie środków, które można zarejestrować. Zapisy można dopasować do środka dopiero po jego zarejestrowaniu. Gruntów i środków w budowie nie można jeszcze zarejestrować, więc ich konta nadal będą tu widoczne.',
    // Task fa2b (issue 246 round 2b): matching posted entries naming no asset.
    'assets.match.banner.agreesTitle':
      'Ewidencja zgadza się z księgą na dzień {date}, ale nie można jeszcze na niej polegać.',
    'assets.match.state.reconciled': 'Zgadza się',
    'assets.match.state.assetDiffers': 'Nie zgadza się',
    'assets.match.state.unreconciled':
      'Nie zgadza się: zapisy bez środka trwałego',
    'assets.match.state.contradicted': 'Nie zgadza się',
    'assets.match.state.indeterminate':
      'Zgadza się, ale nie można na tym polegać',
    'assets.match.line.asset':
      '{account}: wartość początkowa w ewidencji różni się od księgi o {difference}.',
    'assets.match.line.unreconciled':
      '{account}: ewidencja różni się od księgi o {difference}, dokładnie o tyle, ile zawierają zaksięgowane zapisy bez wskazanego środka trwałego.',
    'assets.match.line.contradicted':
      '{account}: ewidencja różni się od księgi o {difference}, a zapisy bez wskazanego środka trwałego tego nie wyjaśniają.',
    'assets.match.line.indeterminate':
      '{account}: księga i ewidencja się zgadzają, ale przez zapisy bez wskazanego środka trwałego nie wiadomo, który środek ile obejmuje.',
    'assets.match.line.lapsed.one': '{count} dopasowanie już się nie liczy.',
    'assets.match.line.lapsed.few': '{count} dopasowania już się nie liczą.',
    'assets.match.line.lapsed.many': '{count} dopasowań już się nie liczy.',
    'assets.match.line.lapsed.other': '{count} dopasowania już się nie liczy.',
    'assets.match.reviewLink.one':
      'Przejrzyj {count} zapis bez środka trwałego',
    'assets.match.reviewLink.few':
      'Przejrzyj {count} zapisy bez środka trwałego',
    'assets.match.reviewLink.many':
      'Przejrzyj {count} zapisów bez środka trwałego',
    'assets.match.reviewLink.other':
      'Przejrzyj {count} zapisu bez środka trwałego',
    'assets.match.why': 'Dlaczego',
    'assets.match.loadFailed':
      'Nie udało się sprawdzić zapisów bez środka trwałego ani dopasowań.',
    'assets.match.retry': 'Spróbuj ponownie',
    'assets.match.section.title':
      '{account}: zapisy bez środka trwałego i dopasowania',
    'assets.match.entries.title': 'Zapisy bez środka trwałego',
    'assets.match.col.date': 'Data',
    'assets.match.col.entry': 'Zapis',
    'assets.match.col.remaining': 'Jeszcze niedopasowane',
    'assets.match.col.suggestion': 'Propozycja Pacioli',
    'assets.match.col.action': 'Przegląd',
    'assets.match.fit.exact': 'Pasuje do planu {asset} za {month}',
    'assets.match.fit.split': 'Plan za {month} dla {count} środków',
    'assets.match.fit.reversal': 'Odwraca zapis dla {asset}',
    'assets.match.fit.ambiguous':
      'Pasujące środki: {count}. Pacioli nie wie, który',
    'assets.match.fit.none': 'Żaden plan nie pasuje',
    'assets.match.mixed':
      'Z datą sprzed bilansu otwarcia środka wprowadzonego później: może to być jego historia.',
    'assets.match.not.OPENING_ENTRY':
      'Zapis otwarcia ksiąg: historia środków, ujęta w ich bilansach otwarcia. Nie jest dopasowywany.',
    'assets.match.not.HAND_BOOKED_DISPOSAL':
      'Uznaje konto środków trwałych, więc wygląda na likwidację, której nie można jeszcze dopasować. Zostaw go albo zapytaj księgowego.',
    'assets.match.not.NOT_JOURNAL_ENTRY':
      'Dopasować można tylko polecenia księgowania.',
    'assets.match.not.MATCH_LAPSED':
      'Jego dopasowanie już się nie liczy: najpierw je cofnij, potem przejrzyj zapis ponownie.',
    'assets.match.not.partial':
      'Dopasowany częściowo: {matched} do {assets}. {remaining} nadal bez środka trwałego. Aby to zmienić, cofnij to dopasowanie i dopasuj cały zapis ponownie.',
    'assets.match.noEligible':
      'Żaden środek na {account} nie może go przyjąć: powód w Szczegółach.',
    'assets.match.review': 'Przejrzyj',
    'assets.match.details': 'Szczegóły',
    'assets.match.close': 'Zamknij',
    'assets.match.confirm': 'Potwierdź dopasowanie',
    'assets.match.saving': 'Zapisywanie…',
    'assets.match.cancel': 'Anuluj',
    'assets.match.takeBack': 'Cofnij',
    'assets.match.review.title': 'Przegląd {entry}',
    'assets.match.review.detailsTitle': '{entry}: szczegóły',
    'assets.match.review.reference': 'dokument {ref} z {date}',
    'assets.match.review.asPosted': 'Jak zaksięgowano',
    'assets.match.review.debit': 'Wn {amount}',
    'assets.match.review.credit': 'Ma {amount}',
    'assets.match.review.scope':
      'Dopasowanie dotyczy tego, co {entry} zawiera na {account} bez środka trwałego: {amount}, per saldo jego pozycji na tym koncie. Sam zapis się nie zmienia; Pacioli sprawdza go i jego zaksięgowanie ponownie przy potwierdzeniu.',
    'assets.match.review.partial':
      'Dopasowanie częściowe: {left} nadal będzie bez środka trwałego i pozostanie na liście.',
    'assets.match.review.suggestion':
      'Propozycja Pacioli, wpisana do sprawdzenia. Nic się nie liczy, dopóki nie potwierdzisz.',
    'assets.match.review.ambiguous':
      '{assets} pasują jednakowo. Pacioli nie wie, który, więc nic nie wpisano.',
    'assets.match.review.none':
      'Żaden plan nie pasuje do tej kwoty. Plan każdego środka za {month} jest pokazany pomocniczo; wybierz tylko to, co wiesz.',
    'assets.match.review.matchTo': 'Dopasuj do',
    'assets.match.review.asset': 'Środek {n}',
    'assets.match.review.amount': 'Kwota {n}',
    'assets.match.review.choose': 'Wybierz środek trwały',
    'assets.match.review.option': '{name} ({asset}): plan za {month} {amount}',
    'assets.match.review.remove': 'Usuń środek {n}',
    'assets.match.review.removeShort': 'Usuń',
    'assets.match.review.add': 'Dodaj kolejny środek',
    'assets.match.review.notOffered.one': 'Niezaproponowane ({count})',
    'assets.match.review.notOffered.few': 'Niezaproponowane ({count})',
    'assets.match.review.notOffered.many': 'Niezaproponowane ({count})',
    'assets.match.review.notOffered.other': 'Niezaproponowane ({count})',
    'assets.match.review.duplicate':
      '{name} ma już zaksięgowaną amortyzację za {month}: {entries}.',
    'assets.match.review.recheck': 'Sprawdzono {entry} w obecnym stanie.',
    'assets.match.review.byMatch': 'dopasowanie',
    'assets.match.review.duplicateCheck':
      'Sprawdzono: {entry} nie jest drugim zaksięgowaniem za {month} dla tych środków.',
    'assets.match.review.closed':
      'Dzień {date} należy do zamkniętego okresu. Nic nie jest księgowane, a {entry} się nie zmienia, ale ewidencja za ten okres będzie wyglądać inaczej niż wcześniej sporządzone kopie.',
    'assets.match.review.note': 'Notatka: dlaczego i co to potwierdza',
    'assets.match.review.noteHelp':
      'Co najmniej {min} znaków. Jest zapisywana z dopasowaniem.',
    'assets.match.review.yourName':
      'Zapisane jako własna decyzja: {name}. Ty lub wskazany zatwierdzający możecie ją cofnąć.',
    'assets.match.review.suggestionOnly': 'Propozycja Pacioli (nie decyzja):',
    'assets.match.review.eligibleLine':
      '{name}: plan za {month} {schedule}; zaksięgowano {booked}; wartość netto {nbv}',
    'assets.match.posted.party': 'kontrahent {v}',
    'assets.match.posted.costCenter': 'MPK {v}',
    'assets.match.posted.project': 'projekt {v}',
    'assets.match.posted.donorRestriction': 'ograniczenie darczyńcy {v}',
    'assets.match.posted.allocationSchedule': 'harmonogram rozliczenia {v}',
    'assets.match.posted.fixedAsset': 'środek {v}',
    'assets.match.sum.now': 'Teraz bez środka trwałego',
    'assets.match.sum.allocated': 'Przypisane tutaj',
    'assets.match.sum.left': 'Pozostanie bez środka trwałego',
    'assets.match.impact.title': 'Co się zmienia dla: {name}',
    'assets.match.impact.accumulated':
      'Umorzenie na dzień {date}: {before} → {after}',
    'assets.match.impact.nbv': 'Wartość netto: {before} → {after}',
    'assets.match.impact.booked':
      'Amortyzacja zaksięgowana łącznie: {before} → {after} (najwyżej: {cap})',
    'assets.match.impact.schedule': 'Plan za {month}: {amount}',
    'assets.match.err.title':
      'Jeszcze nic nie zapisano. Popraw to i potwierdź ponownie:',
    'assets.match.err.asset': 'Wybierz środek trwały.',
    'assets.match.err.twice':
      'Ten środek jest już w innym wierszu: jedna kwota na środek.',
    'assets.match.err.notEligible':
      'Ten środek nie może teraz przyjąć zapisu: wybierz inny.',
    'assets.match.err.noLonger':
      '{name} nie może już przyjąć tego zapisu: wybierz inny środek albo usuń wiersz.',
    'assets.match.err.shape':
      'Wpisz kwotę cyframi, z kropką przed częścią dziesiętną (najwyżej {n}): na przykład 2000000 albo -2000000.',
    'assets.match.err.decimals':
      'Najwyżej {n} miejsc po przecinku w walucie firmy.',
    'assets.match.err.zero':
      '0 niczego nie dopasowuje: podaj kwotę albo usuń wiersz.',
    'assets.match.err.signDepreciation':
      '{entry} księguje amortyzację, więc każda kwota jest dodatnia.',
    'assets.match.err.signReversal':
      '{entry} odwraca amortyzację, więc każda kwota jest ujemna (ze znakiem minus).',
    'assets.match.err.overCap':
      'Amortyzacja {name} wzrosłaby do {after}, ponad wartość początkową pomniejszoną o wartość końcową ({cap}).',
    'assets.match.err.belowFloor':
      'To zdjęłoby więcej niż amortyzacja zaksięgowana dla {name} od jego rozpoczęcia ({booked}).',
    'assets.match.err.over':
      'Razem {total}, więcej niż {remaining}, które {entry} zawiera bez środka trwałego.',
    'assets.match.err.acknowledge':
      'Zaznacz, że sprawdzono pozostałe zapisy z tego miesiąca, albo usuń ten środek.',
    'assets.match.err.recheck':
      'Zaznacz, że sprawdzono {entry} w obecnym stanie: zmienił się od otwarcia.',
    'assets.match.err.changedStale':
      'Nie udało się wczytać nowych danych {entry}: najpierw użyj przycisku Spróbuj ponownie powyżej, a potem sprawdź go przed potwierdzeniem.',
    'assets.match.err.note':
      'Napisz, dlaczego i co to potwierdza, co najmniej {min} znaków.',
    'assets.match.refused.nothing': 'Nic nie zapisano.',
    'assets.match.refused.nameMismatch':
      'Nic nie zapisano. Logowanie właściciela zapisuje decyzje jako {name}, pod nazwą ustawioną przez właściciela. Zdecyduj jako {name} albo niech druga osoba użyje własnego logowania zatwierdzającego.',
    'assets.match.refused.forbidden':
      'Nic nie zapisano. Tylko właściciel lub wskazany zatwierdzający może dopasowywać zapisy i cofać dopasowania.',
    'assets.match.refused.changed':
      '{entry} zmienił się od otwarcia: jego zaksięgowanie w Pacioli jest teraz inne albo w międzyczasie został dopasowany lub anulowany. Poniżej jest stan obecny: sprawdź go przed ponownym potwierdzeniem.',
    'assets.match.refused.changedStale':
      '{entry} zmienił się od otwarcia, a jego nowych danych nie udało się wczytać. Nic nie zostało zapisane. To, co widać poniżej, może być nieaktualne: użyj przycisku Spróbuj ponownie powyżej, a potem sprawdź go przed potwierdzeniem.',
    'assets.match.refused.NEEDS_PERSON':
      'Nic nie zapisano. Dopasowanie to przegląd wykonany przez osobę: zapisuje je właściciel lub wskazany zatwierdzający.',
    'assets.match.refused.NOTE_TOO_SHORT':
      'Nic nie zapisano. Napisz, dlaczego i co to potwierdza, co najmniej 10 znaków.',
    'assets.match.refused.REQUIRED':
      'Nic nie zapisano. Odczytaj zapis ponownie i podaj co najmniej jeden środek i kwotę.',
    'assets.match.refused.UNKNOWN_ACKNOWLEDGEMENT':
      'Nic nie zapisano. Zaakceptować można tylko ostrzeżenie o powtórzonym miesiącu: odśwież stronę i spróbuj ponownie.',
    'assets.match.refused.NOT_EXACT_MONEY':
      'Nic nie zapisano. Kwota ma więcej miejsc po przecinku niż waluta firmy: popraw ją.',
    'assets.match.refused.ZERO_AMOUNT':
      'Nic nie zapisano. Kwota 0 niczego nie dopasowuje: podaj kwotę albo usuń wiersz.',
    'assets.match.refused.DUPLICATE_ASSET':
      'Nic nie zapisano. {asset} podano dwa razy: jedna kwota na środek.',
    'assets.match.refused.MIXED_SIGNS':
      'Nic nie zapisano. Każda kwota ma znak {entry}: dodatni dla amortyzacji, ujemny dla odwrócenia.',
    'assets.match.refused.OVER_REMAINING':
      'Nic nie zapisano. Kwoty razem przekraczają to, co {entry} zawiera bez środka trwałego ({remaining}).',
    'assets.match.refused.NOT_FOUND':
      'Nic nie zapisano. Zapis lub środek już nie istnieje.',
    'assets.match.refused.NOT_MATCHABLE':
      'Nic nie zapisano. {entry} nie może być dopasowany (zapis otwarcia albo ręcznie zaksięgowana likwidacja). Zostaw go albo zapytaj księgowego.',
    'assets.match.refused.NOTHING_TO_MATCH':
      'Nic nie zapisano. {entry} nie zawiera już nic bez środka trwałego.',
    'assets.match.refused.MATCH_EXISTS':
      'Nic nie zapisano. {entry} ma już dopasowanie na tym koncie: najpierw je cofnij, z notatką, a potem dopasuj ponownie.',
    'assets.match.refused.NOT_ON_ACCOUNT':
      'Nic nie zapisano. Umorzenie {asset} jest na innym koncie: wybierz środek z tego konta.',
    'assets.match.refused.BEFORE_OPENING':
      'Nic nie zapisano. {asset} wprowadzono z bilansem otwarcia, który obejmuje już datę {entry}: to jego historia, nie amortyzacja po niej.',
    'assets.match.refused.BEFORE_IN_SERVICE':
      'Nic nie zapisano. {asset} nie był jeszcze używany w dniu {entry}.',
    'assets.match.refused.ASSET_DISPOSED':
      'Nic nie zapisano. {asset} ma zaksięgowaną likwidację, której dopasowanie nie zmieni. Najpierw anuluj likwidację albo zapytaj księgowego.',
    'assets.match.refused.DEPRECIATION_DRAFT_PENDING':
      'Nic nie zapisano. {asset} ma amortyzację w niezaksięgowanym szkicu ({drafts}). Najpierw go zaksięguj albo odrzuć: inaczej ten szkic zaksięgowałby ten sam miesiąc dwa razy.',
    'assets.match.refused.ASSET_DRAFT_PENDING':
      'Nic nie zapisano. {asset} jest w niezaksięgowanym szkicu ({drafts}), na przykład likwidacji. Najpierw go zaksięguj albo odrzuć.',
    'assets.match.refused.OVER_DEPRECIATED':
      'Nic nie zapisano. Amortyzacja {asset} przekroczyłaby wartość początkową pomniejszoną o wartość końcową albo spadłaby poniżej tego, co zaksięgowano od rozpoczęcia. Sprawdź kwoty albo najpierw cofnij powiązane dopasowanie.',
    'assets.match.refused.DUPLICATE_PERIOD':
      'Nic nie zapisano. {asset} ma już zaksięgowaną amortyzację w tym miesiącu ({entries}).',
    'assets.match.refused.NOTHING_TO_UNDO':
      'Nic nie zapisano. Dopasowanie {entry} było już cofnięte ({who}, {when}). {entry} nie ma teraz dopasowania na tym koncie.',
    'assets.match.refused.nothingThere':
      'Nic nie zapisano. {entry} nie ma teraz dopasowania na tym koncie.',
    'assets.match.refused.MATCH_CHANGED':
      'Nic nie zapisano. Otwarte dopasowanie {entry} było już cofnięte. Nowe dopasowanie {entry}: {assets} ({who}, {when}).',
    'assets.match.refused.MATCH_REQUIRED':
      'Nic nie zapisano. Żądanie nie wskazało, które dopasowanie {entry} cofnąć: skopiuj notatkę, załaduj stronę ponownie i cofnij dopasowanie jeszcze raz.',
    'assets.match.refused.then.lapsed': 'To dopasowanie już się nie liczy.',
    'assets.match.refused.then.takeBack':
      'Aby je cofnąć, naciśnij Cofnij przy tym dopasowaniu.',
    'assets.match.refused.then.trySee':
      'Naciśnij Spróbuj ponownie, aby je zobaczyć.',
    'assets.match.refused.then.tick':
      'Jeśli {entry} nie jest drugim zaksięgowaniem, zaznacz, że sprawdzono, i potwierdź ponownie.',
    'assets.match.refused.then.tryTick':
      'Naciśnij Spróbuj ponownie i sprawdź te zapisy, zanim potwierdzisz.',
    'assets.match.noAnswer.match':
      'Serwer nie odpowiedział, więc nie wiadomo, czy dopasowanie {entry} zostało zapisane. Naciśnij Odśwież i sprawdź {entry}, zanim spróbujesz ponownie.',
    'assets.match.noAnswer.back':
      'Serwer nie odpowiedział, więc nie wiadomo, czy dopasowanie {entry} zostało cofnięte. Naciśnij Odśwież i sprawdź je, zanim spróbujesz ponownie.',
    'assets.match.noAnswer.gone':
      '{entry} nie jest już tu na liście zapisów bez środka trwałego. Przy potwierdzaniu serwer nie odpowiedział, więc dopasowanie mogło zostać zapisane: poszukaj {entry} w sekcji Dopasowane zapisy.',
    'assets.match.noAnswer.notNow':
      'Nie można teraz tu dopasować {entry}: szczegóły poniżej są w obecnym stanie. Przy potwierdzaniu serwer nie odpowiedział, więc dopasowanie mogło zostać zapisane: poszukaj {entry} w sekcji Dopasowane zapisy.',
    'assets.match.noAnswer.backGone':
      'Dopasowanie {entry} zostało cofnięte. Przy cofaniu serwer nie odpowiedział, więc mogło to być Twoje cofnięcie albo w międzyczasie zrobił to ktoś inny.',
    'assets.match.recorded.gone':
      '{entry} nie jest już tu na liście zapisów bez środka trwałego. Twoje dopasowanie zostało zapisane, ale teraz się nie liczy: zostało cofnięte albo zmieniły się dane, na których się opierało.',
    'assets.match.recorded.notNow':
      'Nie można teraz tu dopasować {entry}: szczegóły poniżej są w obecnym stanie. Twoje dopasowanie zostało zapisane, ale teraz się nie liczy: zostało cofnięte albo zmieniły się dane, na których się opierało.',
    'assets.match.said.matched': 'Dopasowano {entry} do {assets}.',
    'assets.match.said.partial':
      'Dopasowano {allocated} z {entry} do {assets}; {left} nadal bez środka trwałego.',
    'assets.match.said.gone':
      '{entry} nie jest już tu na liście: został anulowany, dopasowany albo wskazuje teraz swój środek. Nic nie zapisano.',
    'assets.match.said.notNow':
      '{entry} zmienił się w międzyczasie i nie można go teraz tu dopasować: szczegóły poniżej są w obecnym stanie. Nic nie zapisano.',
    'assets.match.said.back':
      'Cofnięto dopasowanie {entry}. Znów nie wskazuje środka trwałego.',
    'assets.match.said.backPartial':
      'Cofnięto dopasowanie {amount} z {entry}: ta kwota znów jest bez środka trwałego.',
    'assets.match.noAnswer.fix': 'Popraw to i potwierdź ponownie:',
    'assets.match.noAnswer.notMatched':
      'Według tego odświeżenia {entry} nie ma tu dopasowania. Możesz potwierdzić ponownie.',
    'assets.match.noAnswer.notTaken':
      'Według tego odświeżenia dopasowanie {entry} nadal obowiązuje, więc do tej chwili nie zostało cofnięte. Możesz cofnąć je ponownie.',
    'assets.match.standing.go': 'Przejdź do obecnego dopasowania {entry}',
    'assets.match.standing.mark': 'Obecne dopasowanie',
    'assets.match.said.backCounting':
      'Cofnięto dopasowanie {entry}. W chwili cofnięcia znów się liczyło, więc zaksięgowana amortyzacja się zmieniła. {changes}.',
    'assets.match.said.backStopped':
      'Cofnięto dopasowanie {entry}. Od otwarcia przestało się liczyć, więc zaksięgowana amortyzacja się nie zmieniła.',
    'assets.match.said.change': '{name}: z {before} na {after}',
    'assets.match.said.backLapsed':
      'Cofnięto nieaktualne dopasowanie {entry}.',
    'assets.match.matched.title': 'Dopasowane zapisy',
    'assets.match.matched.by': 'Dopasował(a) {who}, {when}',
    'assets.match.matched.partial':
      'Częściowe: {left} nadal bez środka trwałego',
    'assets.match.matched.duplicate': 'Zaakceptowano powtórzony miesiąc',
    'assets.match.matched.closedBadge': 'Okres zamknięty',
    'assets.match.matched.closed':
      'Dopasowano w zamkniętym okresie: ewidencja za ten okres wygląda inaczej niż wcześniej sporządzone kopie.',
    'assets.match.back.note': 'Dlaczego cofasz? Co najmniej 10 znaków.',
    'assets.match.back.send': 'Cofnij dopasowanie',
    'assets.match.history.title.one': 'Wcześniejsze decyzje ({count})',
    'assets.match.history.title.few': 'Wcześniejsze decyzje ({count})',
    'assets.match.history.title.many': 'Wcześniejsze decyzje ({count})',
    'assets.match.history.title.other': 'Wcześniejsze decyzje ({count})',
    'assets.match.history.matched':
      '{when}, {who}: dopasowano {entry} do {assets}',
    'assets.match.history.unmatched':
      '{when}, {who}: cofnięto dopasowanie {entry}',
    'assets.match.lapsed.title': 'Dopasowania, które już się nie liczą',
    'assets.match.lapsed.current':
      'To, czy dopasowanie nadal się liczy, sprawdza się według ksiąg w obecnym stanie, nie na wybrany wyżej dzień: ta lista jest aktualna.',
    'assets.match.lapsed.stale':
      'Ta lista może być nieaktualna: nie udało się jej teraz sprawdzić według ksiąg. To, czy dopasowanie nadal się liczy, sprawdza się według ksiąg w obecnym stanie, nie na wybrany wyżej dzień. Spróbuj ponownie, aby ją sprawdzić.',
    'assets.match.lapsed.nowAmount':
      'Teraz {amount} z {entry} jest bez środka trwałego na {account}.',
    'assets.match.lapsed.nowCancelled':
      '{entry} nie zawiera teraz nic na {account}: został anulowany.',
    'assets.match.lapsed.nowNotListed':
      '{entry} nie figuruje na ten dzień jako zapis bez środka trwałego na {account}.',
    'assets.match.lapsed.cancelled':
      'Dopasowanie {entry} do {assets} na {account} już się nie liczy: {entry} anulowano. Teraz nie liczy się dla żadnego środka. Właściciel lub wskazany zatwierdzający może cofnąć dopasowanie, aby usunąć ten komunikat.',
    'assets.match.lapsed.changed':
      'Dopasowanie {entry} do {assets} na {account} już się nie liczy: to, co {entry} zawiera na {account}, zmieniło się od dopasowania. Znów figuruje jako zapis bez środka trwałego; przejrzyj go i dopasuj ponownie, jeśli nadal dotyczy tych środków.',
    'assets.match.lapsed.assetRemoved':
      'Dopasowanie {entry} do {assets} na {account} już się nie liczy: {asset} nie ma już w ewidencji. Właściciel lub wskazany zatwierdzający może cofnąć dopasowanie, aby usunąć ten komunikat.',
    'assets.match.lapsed.notOnAccount':
      'Dopasowanie {entry} do {assets} na {account} już się nie liczy: konto umorzenia {asset} to już nie {account}. Właściciel lub wskazany zatwierdzający może cofnąć dopasowanie, aby usunąć ten komunikat.',
    'assets.match.lapsed.beforeOpening':
      'Dopasowanie {entry} do {assets} na {account} już się nie liczy: bilans otwarcia {asset} obejmuje teraz {date}, więc liczenie także tego zapisu liczyłoby go dwa razy. Właściciel lub wskazany zatwierdzający może cofnąć dopasowanie, aby usunąć ten komunikat.',
    'assets.match.lapsed.beforeInService':
      'Dopasowanie {entry} do {assets} na {account} już się nie liczy: {asset} ma teraz datę przyjęcia do używania po {date}. Właściciel lub wskazany zatwierdzający może cofnąć dopasowanie, aby usunąć ten komunikat.',
    'assets.match.lapsed.afterDisposal':
      'Dopasowanie {entry} do {assets} na {account} już się nie liczy: {entry} ma datę późniejszą niż likwidacja {asset}. Właściciel lub wskazany zatwierdzający może cofnąć dopasowanie, aby usunąć ten komunikat.',
    'assets.match.sources.title': 'Skąd pochodzi jego amortyzacja',
    'assets.match.sources.split':
      'Bilans otwarcia {opening} · Zapisy wskazujące środek {linked} · Dopasowane przez osobę {matched}',
    'assets.match.sources.match':
      '{entry} ({date}): {amount}, dopasował(a) {who}',
    'assets.match.sources.lapsed':
      'Dopasowanie {entry} do tego środka już się nie liczy.',
    'assets.match.sources.see': 'Zobacz {account}',
    'assets.match.orphan.title':
      'Dopasowania, które już się nie liczą, na kontach spoza tej ewidencji',
    'assets.match.orphan.line':
      '{account}: żaden środek w tym widoku ewidencji nie używa tego konta.',
    'assets.match.orphan.section':
      'Żaden środek w tym widoku ewidencji nie używa {account}. Dopasowania poniżej już się nie liczą w księgach w obecnym stanie. Właściciel lub wskazany zatwierdzający może je cofnąć.',
    'assets.match.checking': 'Sprawdzanie dopasowań, które już się nie liczą…',
    'assets.match.backDone':
      'Dopasowanie cofnięte. Nie ma tu już dopasowań, które przestały się liczyć, do przejrzenia.',
    'assets.match.backTaken': 'Dopasowanie cofnięte.',
    'assets.match.checkedNone': 'Nie ma tu nieaktualnych dopasowań do przejrzenia.',
    'assets.match.backStale':
      'Dopasowanie cofnięte. Nie udało się odświeżyć listy dopasowań, które już się nie liczą, więc może być niepełna. Spróbuj ponownie.',
    'assets.match.ineligible.BEFORE_OPENING':
      '{name}: wprowadzony z bilansem otwarcia na {date}; ten zapis należy do tej historii.',
    'assets.match.ineligible.BEFORE_IN_SERVICE':
      '{name}: przyjęty do używania {date}, po tym zapisie.',
    'assets.match.ineligible.ASSET_DISPOSED':
      '{name}: ma zaksięgowaną likwidację ({date}); dopasowanie tego nie zmieni.',
    'assets.match.ineligible.DEPRECIATION_DRAFT_PENDING':
      '{name}: ma amortyzację w niezaksięgowanym szkicu; najpierw go zaksięguj albo odrzuć.',
    'assets.match.ineligible.ASSET_DRAFT_PENDING':
      '{name}: jest w niezaksięgowanym szkicu, na przykład likwidacji; najpierw go zaksięguj albo odrzuć.',
    'assets.match.ineligible.unknown': '{name}: nie może przyjąć tego zapisu.',
    'assets.status.notInService': 'Nieprzyjęty do używania',
    'assets.status.inService': 'W użyciu',
    'assets.status.fullyDepreciated': 'W pełni umorzony',
    'assets.status.disposed': 'Zbyty',
    'schedules.title': 'Rozliczenia międzyokresowe',
    'schedules.intro':
      'Harmonogramy kosztów i przychodów przyszłych okresów na dzień: kwota miesięczna, zaksięgowane i pozostałe kwoty oraz uzgodnienie z księgą główną.',
    'schedules.none': 'Brak harmonogramów na dzień {date}.',
    'schedules.ties':
      'Pozostałe kwoty harmonogramów zgadzają się z księgą główną na dzień {date}.',
    'schedules.noTie':
      'Pozostałe kwoty harmonogramów nie zgadzają się z księgą główną na dzień {date}.',
    'schedules.noTieHelp':
      'Poniżej saldo każdego konta w księdze, pozostała kwota i różnica: zwykle to zapis wprowadzony ręcznie, nie przez harmonogram.',
    // issue 255 (balances with no schedule), issues 282 and 283.
    'schedules.without': 'Salda opłacone lub otrzymane z góry bez harmonogramu na dzień {date}',
    'schedules.changed': 'Harmonogramy zmienione przez anulowanie lub zwrot',
    'schedules.schedule': 'Harmonogram',
    'schedules.months': 'Miesiące',
    'schedules.total': 'Kwota',
    'schedules.monthly': 'Miesięcznie',
    'schedules.posted': 'Zaksięgowano',
    'schedules.remaining': 'Pozostało',
    'schedules.source': 'Dokument źródłowy:',
    'schedules.opening': 'Wprowadzony na dzień {date} z pozostałą kwotą.',
    'schedules.unposted': 'Należne do tego dnia, niezaksięgowane: {amount}',
    'schedules.monthsEnded': 'Minęło miesięcy: {ended} z {months}',
    'schedules.tie.title': 'Uzgodnienie z księgą główną',
    'schedules.tie.balance': 'Konto rozliczeń',
    'schedules.kind.prepaid': 'Koszty przyszłych okresów',
    'schedules.kind.deferred': 'Przychody przyszłych okresów',
    // r20: loyalty (#16), pricing rules and coupons (#15), a lead (#13).
    'nav.pricing': 'Reguły cenowe',
    'nav.loyalty': 'Program lojalnościowy',
    'lists.showDisabled': 'Pokaż też wyłączone',
    'lists.enabled': 'Włączona',
    'lists.disabled': 'Wyłączona',
    'lists.usedOf': 'Użyto {used} z {max}',
    'lists.usedNoLimit': 'Użyto {used}, bez limitu',
    'loyalty.title': 'Programy lojalnościowe',
    'loyalty.intro':
      'Co klienci zbierają na fakturach i ile jest wart punkt. Punkty klienta są na jego stronie kontaktu.',
    'loyalty.none': 'Brak programów lojalnościowych.',
    'loyalty.dates': 'Zbieranie od–do',
    'loyalty.pointValue': 'Wartość punktu',
    'loyalty.expiry': 'Ważność punktów',
    'loyalty.expiryDays': 'Dni od zebrania: {days}',
    'loyalty.noExpiry': 'Bez terminu',
    'loyalty.customers': 'Zapisani klienci',
    'loyalty.uses': 'Użycia',
    'loyalty.expenseAccount': 'Wymiana księgowana na',
    'loyalty.tiers': 'Poziomy',
    'loyalty.tierUnnamed': '(bez nazwy)',
    'loyalty.tier': 'Punkty za 1,00 wartości faktury: {points}, od {from}',
    'loyalty.customerTitle': 'Punkty lojalnościowe: {party}',
    'loyalty.contact': 'Dane kontaktowe',
    'loyalty.notEnrolled':
      'Ten klient nie należy do żadnego programu i nie ma punktów.',
    'loyalty.program': 'Program',
    'loyalty.noProgram': 'obecnie brak',
    'loyalty.redeemable': 'Do wymiany na dzień {date}',
    'loyalty.worth': 'Wartość {amount}',
    'loyalty.invoice': 'Faktura',
    'loyalty.date': 'Data',
    'loyalty.points': 'Punkty',
    'loyalty.tierName': 'Poziom',
    'loyalty.lastDay': 'Ostatni dzień użycia',
    'loyalty.uncovered':
      'Punkty wykorzystane przez klienta, których nie daje już żadna sprzedaż: {points}. Sprzedaż anulowano lub zwrócono po wykorzystaniu jej punktów. Wykorzystano je na {sales}. Nie odejmuje się ich od punktów przyznanych później.',
    'loyalty.invoiceTotal': 'Wartość faktury',
    'loyalty.redeemedValue': 'Wartość wykorzystanych punktów',
    'loyalty.state.active': 'Do wymiany',
    'loyalty.state.expired': 'Wygasłe',
    'loyalty.state.redeemed': 'Wymienione',
    'loyalty.state.later': 'Po tej dacie',
    'loyalty.state.takenBack': 'Odebrane',
    'loyalty.state.notRedeemable': 'Nie do wymiany',
    'loyalty.returnOf': 'Zwrot do {sale}',
    'loyalty.basis':
      'Kwoty i wartość punktu są w walucie ksiąg. Sprzedaż w innej walucie liczy się po jej własnym kursie.',
    'loyalty.foreign.title':
      'Punkty za sprzedaż w innej walucie nie zgadzają się z zasadą programu',
    'loyalty.foreign.amount': '{total} to w księgach {books}.',
    'loyalty.foreign.points':
      'Punkty z tej sprzedaży: {points}. Według zasady: {right}.',
    'loyalty.foreign.unknown':
      'Poziomy programu zmieniły się po tej sprzedaży, więc nie da się obliczyć, ile punktów powinna dać.',
    'loyalty.foreign.used':
      'Wykorzystane punkty z tej różnicy: {count}, na zaksięgowanych sprzedażach. W księgach nie trzeba nic poprawiać: pokazują, ile klient naprawdę zapłacił. Jeśli chcesz odzyskać różnicę od klienta, najpierw zapytaj księgowego.',
    'loyalty.foreign.failed':
      'Nie udało się sprawdzić punktów za sprzedaż w innej walucie.',
    'loyalty.foreign.accountant':
      'Jeśli księgowy odkłada część przychodu na niewykorzystane punkty, powiedz mu o tych sprzedażach.',
    'loyalty.foreign.open': 'Otwórz klienta, aby zobaczyć sprzedaże.',
    'loyalty.foreign.why':
      'Wcześniejsze wersje liczyły punkty od kwoty w walucie sprzedaży; przyznane punkty nie zmieniają się same.',
    'loyalty.foreign.left':
      'Punkty pozostałe z tej sprzedaży po zwrotach: {points}. Według zasady: {right}.',
    'loyalty.foreign.none':
      'Ta sprzedaż nie dała punktów; według zasady: {right}. Powód mógł być inny, na przykład program był wtedy wyłączony, więc najpierw to sprawdź.',
    'loyalty.foreign.showMore': 'Pokaż więcej (pozostało: {count})',
    'loyalty.foreign.customers.one': '{count} klient',
    'loyalty.foreign.customers.few': '{count} klientów',
    'loyalty.foreign.customers.many': '{count} klientów',
    'loyalty.foreign.customers.other': '{count} klienta',
    'loyalty.pointsLink': 'Punkty lojalnościowe',
    'loyalty.entryCount.one': '{count} wpis',
    'loyalty.entryCount.few': '{count} wpisy',
    'loyalty.entryCount.many': '{count} wpisów',
    'loyalty.entryCount.other': '{count} wpisu',
    'pricing.title': 'Reguły cenowe i kody rabatowe',
    'pricing.intro':
      'Rabaty stosowane na fakturach: towary, rabat, priorytet i daty każdej reguły oraz kody rabatowe, które ją włączają, z liczbą użyć.',
    'pricing.tab.rules': 'Reguły cenowe',
    'pricing.tab.coupons': 'Kody rabatowe',
    'pricing.noRules': 'Brak reguł cenowych.',
    'pricing.noCoupons': 'Brak kodów rabatowych.',
    'pricing.rule': 'Reguła',
    'pricing.items': 'Towary',
    'pricing.discount': 'Rabat',
    'pricing.priority': 'Priorytet',
    'pricing.valid': 'Ważność',
    'pricing.couponOnly': 'Wymaga kodu',
    'pricing.quantity': 'Ilość {from} – {to}',
    'pricing.amount': 'Kwota {from} – {to}',
    'pricing.discount.rate': 'Cena {value}',
    'pricing.discount.percentage': '{value}% rabatu',
    'pricing.discount.amount': '{value} mniej za jednostkę',
    'pricing.validity.always': 'Zawsze',
    'pricing.validity.valid': 'Obowiązuje',
    'pricing.validity.notYet': 'Jeszcze nie',
    'pricing.validity.ended': 'Zakończona',
    'pricing.ruleCount.one': '{count} reguła cenowa',
    'pricing.ruleCount.few': '{count} reguły cenowe',
    'pricing.ruleCount.many': '{count} reguł cenowych',
    'pricing.ruleCount.other': '{count} reguły cenowej',
    'pricing.couponCount.one': '{count} kod rabatowy',
    'pricing.couponCount.few': '{count} kody rabatowe',
    'pricing.couponCount.many': '{count} kodów rabatowych',
    'pricing.couponCount.other': '{count} kodu rabatowego',
    'pricing.coupon': 'Kod',
    'pricing.uses': 'Użycia',
    'pricing.remaining': 'Pozostało',
    'pricing.usedUp': 'Wykorzystany',
    'pricing.noLimit': 'Bez limitu',
    'lead.customer': 'Klient utworzony z leada',
    'lead.notConverted': 'Jeszcze nie klient',
    'pricing.quantityFrom': 'Ilość od {from}',
    'pricing.quantityTo': 'Ilość do {to}',
    'pricing.amountFrom': 'Kwota od {from}',
    'pricing.amountTo': 'Kwota do {to}',
    // r21 add: loyalty as at a date (#16).
    'loyalty.recordedAsOf': 'Zapisane na dzień {date}',
    'loyalty.recordedHelp': 'Zapisy do tego dnia, z wygasłymi punktami.',
    'loyalty.balanceNow':
      'Saldo klienta w księgach teraz, z późniejszymi zapisami: {points}.',
    'loyalty.notRedeemable':
      'Zapisanych punktów, których nie można wymienić na dzień {date}: {points} (do tego dnia wygasły lub są zarezerwowane na późniejszą wymianę).',
    'loyalty.badDate': 'Nieprawidłowa data.',
    // r22: stock (#18).
    'nav.stock': 'Magazyn',
    'nav.stockBalance': 'Stan',
    'nav.stockLedger': 'Kartoteka',
    'nav.stockLedger.owner': 'Ruchy magazynowe',
    'nav.stockTie': 'Uzgodnienie z księgą',
    'field.movementType': 'Ruch',
    'field.backReference': 'Z dokumentu',
    'partial.stockNoPosting':
      'Ten dokument magazynowy zapisano przed podpisaniem jego księgowania; nie widać, co księguje.',
    'stock.balance.title': 'Stan magazynu',
    'stock.balance.intro':
      'Ilość i wartość każdego towaru w każdym miejscu na dzień.',
    'stock.balance.none': 'Brak zapasów na dzień {date}.',
    'stock.ledger.title': 'Kartoteka magazynowa',
    'stock.ledger.title.owner': 'Ruchy magazynowe',
    'stock.ledger.intro':
      'Wszystkie zapisy magazynowe w kolejności wyceny: przyjęcie lub wydanie, zmiana wartości i stan po nim.',
    'stock.ledger.intro.owner': 'Wszystko, co przyjęto lub wydano, po kolei, z wartością i stanem po każdym ruchu.',
    'stock.ledger.none': 'Brak zapisów magazynowych.',
    'stock.ledger.range': '{from} – {to}: zapisów {count}',
    'stock.ledger.toOnly': 'Do {to}: zapisów {count}',
    'stock.tie.title': 'Magazyn a księga główna',
    'stock.tie.intro':
      'Wartość zapasów wobec salda kont zapasów w księdze głównej, na dzień.',
    'stock.tie.ties':
      'Wartość zapasów równa się saldu kont zapasów na dzień {date}.',
    'stock.tie.noTie':
      'Wartość zapasów i saldo kont zapasów różnią się o {difference} na dzień {date}.',
    'stock.tie.noTieHelp':
      'Zwykle to ręczny zapis na koncie zapasów albo saldo wprowadzone bez zapisów magazynowych.',
    'stock.tie.stockValue': 'Wartość zapasów',
    'stock.tie.ledger': 'Konta zapasów (księga główna)',
    'stock.tie.difference': 'Różnica (wartość zapasów − księga)',
    'stock.tie.kept':
      'Koszty do sprawdzenia',
    'stock.tie.keptHelp':
      'Te dokumenty uwzględniały towar z dokumentu, który później anulowano. Może to być celowe. Późniejsza sprzedaż towaru wyrówna różnicę, więc nie poprawiaj jej zapisem księgowym. Jeśli towaru już nie ma, ta kwota pozostaje na koncie zapasów do następnego przyjęcia. Zapytaj o nią księgowego przed końcem roku. Lista może być niepełna: przy koszcie średnim albo po anulowaniu zwrotu od klienta.',
    'stock.tie.keptRow':
      '{doc}, {date}: {item}, koszt {cost}. Anulowano: {cancelled}.',
    'stock.tie.accounts': 'Konta zapasów',
    'stock.col.location': 'Miejsce',
    'stock.col.value': 'Wartość',
    'stock.col.date': 'Data',
    'stock.col.valueChange': 'Zmiana wartości',
    'stock.entry.discountInStock':
      'Rabat z faktury zakupu na towar nadal w magazynie',
    'controlFindings.title': 'Możliwy duplikat',
    'controlFindings.billExact': 'Wygląda na tę samą fakturę co {others}: {what}.',
    'controlFindings.billLikely': 'Może to być ta sama faktura co {others}: ten sam dostawca i ta sama kwota, daty najwyżej tydzień od siebie.',
    'controlFindings.payment': 'Może to być ta sama płatność co {others}: ten sam dostawca i ta sama kwota, zapłacone najwyżej 3 dni od siebie, a część pieniędzy nie jest przypisana do faktury.',
    'controlFindings.by.einvoice': 'ta sama e-faktura (NIP sprzedawcy, seria i numer)',
    'controlFindings.by.peppol': 'ten sam dokument Peppol',
    'controlFindings.by.billNumber': 'ten sam numer faktury dostawcy',
    'controlFindings.suppliers':
      'Należą do różnych kontrahentów z tym samym NIP ({suppliers}): dostawca mógł zostać wprowadzony dwa razy.',
    'controlFindings.afterBatch':
      'To tylko ostrzeżenie: nie zmienia tego, co zatwierdzasz. Jeśli to duplikat, nie księguj go dwa razy: Odrzuć zwraca całą partię, a agent może poprosić ponownie bez tego dokumentu; albo anuluj lub zwróć dokument już zaksięgowany.',
    'controlFindings.batch':
      'Dokumenty w tej partii, które mogą być duplikatami ({count}), każdy oznaczony poniżej:',
    'controlFindings.batchSummary.one':
      '{count} dokument może być duplikatem (zobacz dokumenty poniżej).',
    'controlFindings.batchSummary.few':
      '{count} dokumenty mogą być duplikatami (zobacz dokumenty poniżej).',
    'controlFindings.batchSummary.many':
      '{count} dokumentów może być duplikatami (zobacz dokumenty poniżej).',
    'controlFindings.batchSummary.other':
      '{count} dokumentu może być duplikatem (zobacz dokumenty poniżej).',
    'controlFindings.andSeparator': ' i ',
    'controlFindings.unavailable':
      'Nie udało się sprawdzić tego dokumentu pod kątem duplikatów, więc brak ostrzeżenia nie oznacza, że wszystko jest w porządku.',
    'controlFindings.unavailableBatchAll':
      'Nie udało się sprawdzić dokumentów w tej partii pod kątem duplikatów, więc brak ostrzeżeń nie oznacza, że wszystko jest w porządku.',
    'controlFindings.unavailableBatchSome':
      'Nie udało się sprawdzić tych dokumentów pod kątem duplikatów, więc brak ostrzeżeń przy nich nie oznacza, że wszystko jest w porządku:',
    'controlFindings.checkByHand':
      'Zobacz rozrachunki z {party} z okresu wokół tej daty',
    'controlFindings.after': 'To tylko ostrzeżenie: nie zmienia tego, co zatwierdzasz. Jeśli to duplikat, nie księguj go dwa razy: odrzuć wersję roboczą albo anuluj lub zwróć dokument już zaksięgowany.',
    // Issue 237 round 3: the Control findings page and the notes for every kind.
    'controlFindings.kind.DUPLICATE_BILL': 'Faktury, które mogą być duplikatami',
    'controlFindings.kind.DUPLICATE_PAYMENT': 'Płatności, które mogą być duplikatami',
    'controlFindings.kind.UNSUPPORTED_MANUAL_JE': 'Ręczne zapisy bez załącznika',
    'controlFindings.kind.UNUSUAL_PAIR': 'Konta użyte razem po raz pierwszy',
    'controlFindings.kind.PRICE_CREEP': 'Ceny, które wzrosły',
    'controlFindings.noteTitle.UNSUPPORTED_MANUAL_JE': 'Do tego zapisu nic nie dołączono',
    'controlFindings.noteTitle.UNUSUAL_PAIR': 'Te konta nie były dotąd używane razem',
    'controlFindings.noteTitle.PRICE_CREEP': 'Ta cena wzrosła',
    'controlFindings.noteBody.UNSUPPORTED_MANUAL_JE': 'Nic nie pokazuje, skąd pochodzi ten zapis. Poproś agenta o dołączenie dokumentu źródłowego (faktury, paragonu, umowy) przed zatwierdzeniem: po zaksięgowaniu nie można go już dołączyć.',
    'controlFindings.noteBody.UNUSUAL_PAIR': 'W ostatnim roku żaden zapis nie łączył tych kont. Sprawdź, czy zaksięgowano go na właściwe konta.',
    'controlFindings.noteBody.PRICE_CREEP': 'Dostawca liczy za pozycję na tej fakturze więcej niż na wcześniejszych. To tylko ostrzeżenie: porównaj z tamtymi fakturami i zapytaj dostawcę, jeśli to nieoczekiwane.',
    'controlFindings.seeAll': 'Zobacz wszystkie ustalenia za {month}',
    'controlFindings.seeMonth': 'Zobacz ustalenia za {month} (zaksięgowane dokumenty)',
    'controlFindings.note.pairs': 'Ten zapis: {pairs}.',
    'controlFindings.note.price': '{item} po {price}, o {rise}% więcej niż {baseline}, {since}.',
    'controlFindings.page.alsoListed': 'Również w sekcji',
    'controlFindings.page.sign.history': 'Wcześniejsze zatwierdzenia',
    'controlFindings.dismissedLine': 'Sprawdzone i odrzucone przez: {by}, {when} ({category}): {note}',
    'controlFindings.otherSummary': 'Dokumenty z innymi ustaleniami: {count} (zobacz dokumenty poniżej).',
    'controlFindings.marker.SELF_APPROVED': 'zatwierdzony przez osobę, która go utworzyła',
    'controlFindings.marker.POSTED_LATE': 'zaksięgowany ponad 10 dni po swojej dacie, w późniejszym miesiącu',
    'controlFindings.marker.UNUSUAL_PREPARER': 'utworzony przez osobę, która ostatnio nie robiła ręcznych zapisów',
    'controlFindings.marker.UNUSUAL_PAIR': 'łączy konta, których w ostatnim roku nie używano razem',
    'controlFindings.marker.SELDOM_USED_ACCOUNT': 'używa rzadko używanego konta',
    'controlFindings.marker.PERIOD_END': 'z datą z ostatnich 3 dni miesiąca',
    'controlFindings.marker.ROUND_AMOUNT': 'okrągła kwota',
    'controlFindings.marker.LITTLE_DESCRIPTION': 'opis krótszy niż 10 znaków',
    'controlFindings.category.notDuplicate': 'To nie duplikat',
    'controlFindings.category.expectedPrice': 'Cena jest oczekiwana',
    'controlFindings.category.supportElsewhere': 'Dokument jest przechowywany gdzie indziej',
    'controlFindings.category.correctAsBooked': 'Zaksięgowano poprawnie',
    'controlFindings.category.somethingElse': 'Coś innego (opisz w notatce)',
    'controlFindings.page.title': 'Ustalenia kontrolne',
    'controlFindings.page.intro': 'Co kontrole znalazły w okresie: możliwe duplikaty, ręczne zapisy bez załącznika, konta użyte razem po raz pierwszy i wzrosty cen. Odrzuć to, co sprawdzono, a potem zatwierdź przegląd. Nic tutaj nie księguje, nie zatwierdza ani niczego nie wstrzymuje.',
    'controlFindings.page.introViewer': 'Co kontrole znalazły w okresie: możliwe duplikaty, ręczne zapisy bez załącznika, konta użyte razem po raz pierwszy i wzrosty cen, wraz z odpowiedziami i zatwierdzeniami właściciela i zatwierdzających. Możesz tę stronę czytać, ale nie zmieniać.',
    'controlFindings.page.back': 'Koniec miesiąca',
    'controlFindings.page.period': '{from} – {to}',
    'controlFindings.page.filter': 'Pokaż ustalenia',
    'controlFindings.page.status.all': 'Wszystkie ({count})',
    'controlFindings.page.status.open': 'Otwarte ({count})',
    'controlFindings.page.status.dismissed': 'Odrzucone ({count})',
    'controlFindings.page.status.resolved': 'Rozwiązane ({count})',
    'controlFindings.page.badge.open': 'Otwarte',
    'controlFindings.page.badge.dismissed': 'Odrzucone',
    'controlFindings.page.badge.resolved': 'Rozwiązane',
    'controlFindings.page.listTitle': 'Ustalenia, {period}',
    'controlFindings.page.none': 'Kontrole nic nie znalazły w tym okresie.',
    'controlFindings.page.noneWithStatus': 'Brak ustaleń o tym statusie w tym okresie.',
    'controlFindings.page.line.billExact': '{documents} wyglądają na tę samą fakturę: {what}.',
    'controlFindings.page.line.billLikely': '{documents} mogą być tą samą fakturą: ten sam dostawca i suma, daty najwyżej tydzień od siebie.',
    'controlFindings.page.line.payment': '{documents} mogą być tą samą płatnością: ten sam dostawca i kwota, zapłacone najwyżej 3 dni od siebie.',
    'controlFindings.page.line.unsupported': '{document}, {amount}: bez załącznika.',
    'controlFindings.page.line.pair': '{document}: {pairs}.',
    'controlFindings.page.pair': 'Wn {debit}, Ma {credit}',
    'controlFindings.page.line.price': '{document}: {item} od {party} po {price}, o {rise}% więcej niż {baseline}, {since}.',
    'controlFindings.page.since.recent': 'ostatnia cena',
    'controlFindings.page.since.year': 'cena z początku roku',
    'controlFindings.page.changes.added': 'nowe: {count} ({documents})',
    'controlFindings.page.changes.removed': 'już nieznalezione: {count} ({documents})',
    'controlFindings.page.changes.now.open': 'znów otwarte: {count} ({documents})',
    'controlFindings.page.changes.now.dismissed': 'odrzucone: {count} ({documents})',
    'controlFindings.page.changes.now.resolved': 'rozwiązane: {count} ({documents})',
    'controlFindings.page.samePerson.approver': 'Jesteś osobą, która zatwierdziła {document}: zapis to odnotuje.',
    'controlFindings.page.samePerson.drafter': 'Jesteś osobą, która utworzyła {document}: zapis to odnotuje.',
    'controlFindings.page.samePerson.both': 'Jesteś osobą, która utworzyła i zatwierdziła {document}: zapis to odnotuje.',
    'controlFindings.page.dismissedBy': 'Odrzucone przez: {by}, {when}: {category}.',
    'controlFindings.page.resolvedBy': 'Rozwiązane przez {documents}.',
    'controlFindings.page.earlier': 'Ustalenie z {documents} zostało odrzucone przez: {by}, {when}; to ma jeszcze inny dokument, więc jest znów otwarte.',
    'controlFindings.page.form.dismiss': 'Odrzuć',
    'controlFindings.page.form.undo': 'Cofnij odrzucenie',
    'controlFindings.page.form.category': 'Co ustalono',
    'controlFindings.page.form.choose': 'Wybierz',
    'controlFindings.page.form.categoryRequired': 'Wybierz, co ustalono.',
    'controlFindings.page.form.note': 'Dlaczego odrzucasz',
    'controlFindings.page.form.undoNote': 'Dlaczego cofasz',
    'controlFindings.page.form.noteHelp': 'Co najmniej {min} znaków. Notatka zostaje przy ustaleniu, z Twoim imieniem i czasem, i nie można jej zmienić.',
    'controlFindings.page.form.noteShort': 'Napisz co najmniej {min} znaków.',
    'controlFindings.page.form.sendDismiss': 'Odrzuć to ustalenie',
    'controlFindings.page.form.sendUndo': 'Cofnij odrzucenie',
    'controlFindings.page.form.cancel': 'Anuluj',
    'controlFindings.page.form.saidDismissed': 'Odrzucone: {documents}.',
    'controlFindings.page.form.saidUndone': 'Znów otwarte: {documents}.',
    'controlFindings.page.sign.title': 'Zatwierdź przegląd',
    'controlFindings.page.sign.titleViewer': 'Zatwierdzenia przeglądu',
    'controlFindings.page.sign.counts': 'Ustalenia za {period}: {all}, w tym otwarte {open}, odrzucone {dismissed}, rozwiązane {resolved}.',
    'controlFindings.page.sign.outOfDate': 'Ostatnie zatwierdzenie ({when}) jest nieaktualne: {changes}.',
    'controlFindings.page.sign.note': 'Co przejrzano',
    'controlFindings.page.sign.noteRequired': 'Napisz, co przejrzano.',
    'controlFindings.page.sign.confirm': 'Zatwierdzenie odnotuje, że przejrzano te ustalenia (wszystkich: {count}) w obecnym stanie, z Twoim imieniem i czasem.',
    'controlFindings.page.sign.confirmOpen': 'Zatwierdzenie odnotuje, że przejrzano te ustalenia (wszystkich: {count}) w obecnym stanie, z Twoim imieniem i czasem. Otwarte ({open}) pozostają otwarte.',
    'controlFindings.page.sign.send': 'Zatwierdź',
    'controlFindings.page.sign.said': 'Zatwierdzono: {period}.',
    'controlFindings.page.sign.conflict': 'Ustalenia zmieniły się od odczytu: {changes}. Notatka została zachowana: przejrzyj listę ponownie i zatwierdź.',
    'controlFindings.page.sign.conflictAnswers': 'ktoś odpowiedział na ustalenie',
    'controlFindings.page.sign.past': 'Zatwierdzone przez: {by}, {when}',
    'controlFindings.page.sign.changedSince': 'Zmiany od tego czasu: {changes}.',
    'controlFindings.page.sign.details': 'Szczegóły zapisu',
    'controlFindings.page.sign.detailsBody': 'Skrót {digest}, wersja reguł {version}, zatwierdzone jako {kind}.',
    'controlFindings.page.cannot.noSeriesOrNumber': 'Faktury bez serii lub numeru: {count}. Nie można było ich dokładnie sprawdzić.',
    'controlFindings.page.cannot.noSupplierTaxCode': 'Faktury od dostawcy bez numeru podatkowego: {count}. Nie można było ich dokładnie sprawdzić.',
    'controlFindings.page.cannot.noSupplierBillNumber': 'Faktury bez numeru faktury dostawcy: {count}. Nie można było ich dokładnie sprawdzić.',
    'controlFindings.page.cannot.tooLittleHistory': 'Zapisy z mniej niż 90 dniami ksiąg przed nimi: {count}. Nie można ich było porównać z ostatnim rokiem.',
    'controlFindings.page.cannot.noPostingTime': 'Zapisy bez zapisanej chwili księgowania: {count}. Nie można było sprawdzić, czy zaksięgowano je z opóźnieniem.',
    'controlFindings.page.cannot.genericItem': 'Wiersze faktur z pozycją ogólną: {count}. Nie można było porównać ich cen.',
    'controlFindings.page.population.title': 'Co sprawdzono',
    'controlFindings.page.population.bills': 'Faktury: {count} (oraz wersje robocze: {drafts})',
    'controlFindings.page.population.payments': 'Płatności: {count}',
    'controlFindings.page.population.entries': 'Ręczne zapisy: {count}, w tym z dokumentem: {supported}',
    'controlFindings.page.population.lines': 'Wiersze faktur z porównaną ceną: {count}',
    // Task fa3 (issue 246 round 3): depreciation a draft may book twice.
    'fixedAssetWarning.title': 'Amortyzacja może zostać zaksięgowana dwa razy',
    'fixedAssetWarning.titleBasis':
      'Amortyzacja w tym szkicu nie zgadza się już z ewidencją',
    'fixedAssetWarning.unlinked':
      'Zapisy bez wskazanego środka trwałego wynoszą na tym koncie {amount}. Jeśli część z nich to amortyzacja {assets}, ten szkic księguje ją drugi raz.',
    'fixedAssetWarning.unlinkedMaybe':
      'Zapisy bez wskazanego środka trwałego wynoszą na tym koncie {amount}. Jeśli część z nich to amortyzacja {assets}, ten szkic może księgować ją drugi raz; nie da się tego stwierdzić, bo szkic może już uwzględniać jej część (zob. niżej).',
    'fixedAssetWarning.inBatch':
      '{amount} z tego to szkice z tego pakietu, jeszcze niezaksięgowane: zostaną zaksięgowane tą samą decyzją.',
    'fixedAssetWarning.entry': '{date}: {amount}',
    'fixedAssetWarning.entryInBatch':
      '{date}: {amount}, w tym pakiecie, jeszcze niezaksięgowany',
    'fixedAssetWarning.entryPartial':
      '{date}: {amount} nadal bez środka trwałego ({unnamed}, z czego dopasowanie objęło {matched})',
    'fixedAssetWarning.showMore': 'Pokaż więcej zapisów ({count})',
    'fixedAssetWarning.showFewer': 'Pokaż mniej zapisów',
    'fixedAssetWarning.beyond':
      'Więcej zapisów ({count}) w Ewidencji środków trwałych',
    'fixedAssetWarning.basis.needs':
      '{asset}: ten szkic księguje {drafted}, ale harmonogram wymaga {due} do {date}: {schedule} według harmonogramu, minus {booked} zaksięgowane lub ujęte w szkicach dla niego do {date} poza tym szkicem.',
    'fixedAssetWarning.basis.nothing':
      '{asset}: ten szkic księguje {drafted}, ale do {date} nic więcej nie przypada: harmonogram sięga {schedule}, a {booked} jest już zaksięgowane lub ujęte w szkicach do {date} poza tym szkicem.',
    'fixedAssetWarning.basis.beyond':
      '{asset}: ten szkic księguje {drafted}, ale do {date} nic więcej nie przypada: {booked} jest już zaksięgowane lub ujęte w szkicach do {date} poza tym szkicem, o {beyond} więcej niż {schedule} według harmonogramu.',
    'fixedAssetWarning.basis.notInService':
      '{asset}: ten szkic księguje {drafted}, ale środek jest użytkowany dopiero od {inService}, więc do {date} nic nie przypada.',
    'fixedAssetWarning.basis.openingCovers':
      '{asset}: ten szkic księguje {drafted}, ale bilans otwarcia z {opening} obejmuje już {date}, więc nic nie przypada.',
    'fixedAssetWarning.basis.disposed':
      '{asset}: ten szkic księguje {drafted}, ale środek zbyto {disposalDate} ({entry}), więc nic więcej nie przypada.',
    'fixedAssetWarning.basis.disposalDrafted':
      '{asset}: ten szkic księguje {drafted}, ale zbycie środka ujęto w szkicu na {disposalDate} ({entry}), który księguje amortyzację do tego dnia, więc tutaj nic więcej nie przypada.',
    'fixedAssetWarning.basis.laterPart':
      '{asset}: ten szkic księguje {drafted}, ale potrzeba {due}: do {date} przypada {left}, a amortyzacja z późniejszą datą (wymieniona niżej) obejmuje już z tego {held}.',
    'fixedAssetWarning.basis.laterAll':
      '{asset}: ten szkic księguje {drafted}, ale nic więcej nie potrzeba: do {date} przypada {left}, a amortyzacja z późniejszą datą (wymieniona niżej) obejmuje już całość.',
    'fixedAssetWarning.basis.laterOver':
      '{asset}: ten szkic księguje {drafted}, ale nic więcej nie potrzeba: do {date} przypada {left}, lecz razem z amortyzacją z późniejszą datą (wymienioną niżej) zaksięgowano już o {beyond} więcej, niż przewiduje harmonogram.',
    'fixedAssetWarning.basis.why':
      'Coś zmieniło się po sporządzeniu tego szkicu: dopasowanie wygasło, zapis wskazujący środek zaksięgowano, ujęto w szkicu lub anulowano albo zmieniono dane środka. Otwarte szkice wskazujące środek, z datą do daty tego szkicu, liczą się jako zaksięgowane.',
    'fixedAssetWarning.basis.whyLater':
      'Coś zmieniło się po sporządzeniu tego szkicu (dopasowanie wygasło, zapis wskazujący środek zaksięgowano, ujęto w szkicu lub anulowano albo zmieniono dane środka) albo przy sporządzaniu policzono amortyzację środka z datą późniejszą niż ten szkic (wymienioną niżej), jak robiły to starsze wersje Pacioli. Otwarte szkice wskazujące środek, z datą do daty tego szkicu, liczą się jako zaksięgowane.',
    'fixedAssetWarning.basis.unnamedAlso':
      'Na tym koncie są też zapisy bez wskazanego środka trwałego.',
    'fixedAssetWarning.wayOut.label': 'Co zrobić',
    'fixedAssetWarning.wayOut.factDrafts':
      'Szkice amortyzacji z datą późniejszą niż ten wskazują: {assets} ({entries}); póki którykolwiek z nich jest otwarty, nie da się zapisać dopasowania.',
    'fixedAssetWarning.wayOut.factPosted':
      'Amortyzacja z datą późniejszą niż ten szkic jest już zaksięgowana dla: {assets} ({entries}). Ponowne sporządzenie miesiąca ją uwzględni.',
    'fixedAssetWarning.wayOut.factDraftsCounted':
      'Szkice amortyzacji z datą późniejszą niż ten wskazują: {assets} ({entries}). Ponowne sporządzenie miesiąca je uwzględni.',
    'fixedAssetWarning.wayOut.checkEntries':
      'Najpierw sprawdź, czego dotyczą wymienione wyżej kwoty, które nie wskazują środka trwałego.',
    'fixedAssetWarning.wayOut.ifNotTheirs.approval':
      'Jeśli żadna z nich nie jest amortyzacją dla: {assets}, ten szkic można zatwierdzić.',
    'fixedAssetWarning.wayOut.ifNotTheirs.batch':
      'Jeśli żadna z nich nie jest amortyzacją dla: {assets}, ta uwaga nie jest powodem do odrzucenia pakietu.',
    'fixedAssetWarning.wayOut.ifNotTheirs.draft':
      'Jeśli żadna z nich nie jest amortyzacją dla: {assets}, ten szkic może pozostać bez zmian.',
    'fixedAssetWarning.wayOut.ifTheirs.reject.approval':
      'Jeśli któraś jest, odrzuć ten wniosek i przejdź do kolejnych kroków. Odrzucenie nie usuwa szkicu.',
    'fixedAssetWarning.wayOut.ifTheirs.reject.batch':
      'Jeśli któraś jest, odrzuć ten pakiet i przejdź do kolejnych kroków. Wraca cały, żaden szkic nie zostaje usunięty.',
    'fixedAssetWarning.wayOut.ifTheirs.reject.draft':
      'Jeśli któraś jest, przejdź do kolejnych kroków. Jeśli ten szkic czeka na zatwierdzenie, poproś o odrzucenie wniosku.',
    'fixedAssetWarning.wayOut.ifTheirs.rejectLater.draft':
      'Jeśli któraś jest, przejdź do kolejnych kroków. Jeśli ten szkic lub późniejsze czekają na zatwierdzenie, poproś o odrzucenie tych wniosków.',
    'fixedAssetWarning.wayOut.checkLater':
      'Najpierw sprawdź wymienione wyżej późniejsze zapisy: jeśli któryś księguje za dużo, poproś o jego poprawienie, a ten szkic może być prawidłowy.',
    'fixedAssetWarning.wayOut.ifNotRight.reject.approval':
      'Tylko jeśli ten szkic nadal nie jest prawidłowy, odrzuć ten wniosek i przejdź do kolejnych kroków. Odrzucenie nie usuwa szkicu.',
    'fixedAssetWarning.wayOut.ifNotRight.reject.batch':
      'Tylko jeśli ten szkic nadal nie jest prawidłowy, odrzuć ten pakiet i przejdź do kolejnych kroków. Wraca cały, żaden szkic nie zostaje usunięty.',
    'fixedAssetWarning.wayOut.ifNotRight.reject.draft':
      'Tylko jeśli ten szkic nadal nie jest prawidłowy, przejdź do kolejnych kroków. Jeśli czeka na zatwierdzenie, poproś o odrzucenie wniosku.',
    'fixedAssetWarning.wayOut.ifNotRight.rejectLater.draft':
      'Tylko jeśli ten szkic nadal nie jest prawidłowy, przejdź do kolejnych kroków. Jeśli ten szkic lub późniejsze czekają na zatwierdzenie, poproś o odrzucenie tych wniosków.',
    'fixedAssetWarning.wayOut.reject.approval':
      'Odrzuć ten wniosek. Odrzucenie nie usuwa szkicu.',
    'fixedAssetWarning.wayOut.reject.batch':
      'Odrzuć ten pakiet. Wraca cały, żaden szkic nie zostaje usunięty.',
    'fixedAssetWarning.wayOut.reject.draft':
      'Jeśli ten szkic czeka na zatwierdzenie, poproś o odrzucenie wniosku.',
    'fixedAssetWarning.wayOut.rejectLater.draft':
      'Jeśli ten szkic lub późniejsze czekają na zatwierdzenie, poproś o odrzucenie tych wniosków.',
    'fixedAssetWarning.wayOut.discardAsk':
      'Poproś o usunięcie szkicu: póki jest otwarty, nie da się zapisać dopasowania.',
    'fixedAssetWarning.wayOut.discardSelf':
      'Usuń szkic: póki jest otwarty, nie da się zapisać dopasowania.',
    'fixedAssetWarning.wayOut.discardLaterAsk':
      'Poproś o usunięcie tego szkicu i tych późniejszych szkiców: póki ten jest otwarty, nie da się zapisać dopasowania. Usunięcie tylko tego szkicu nie wystarczy.',
    'fixedAssetWarning.wayOut.discardLaterSelf':
      'Usuń ten szkic i te późniejsze szkice: póki ten jest otwarty, nie da się zapisać dopasowania. Usunięcie tylko tego szkicu nie wystarczy.',
    'fixedAssetWarning.wayOut.match':
      'Dopasuj zapisy do środków w Ewidencji środków trwałych albo poproś księgowego o ich anulowanie i ponowne zaksięgowanie ze wskazaniem środka, którego amortyzacji dotyczy, w obu wierszach (koszt amortyzacji i umorzenie; z podziałem na środki, jeśli dotyczy kilku).',
    'fixedAssetWarning.wayOut.matchPosted':
      'Dopasuj zaksięgowane zapisy do środków w Ewidencji środków trwałych albo poproś księgowego o ich anulowanie i ponowne zaksięgowanie ze wskazaniem środka, którego amortyzacji dotyczy, w obu wierszach (koszt amortyzacji i umorzenie; z podziałem na środki, jeśli dotyczy kilku).',
    'fixedAssetWarning.wayOut.batchDrafts':
      'Szkiców z tego pakietu, które nie wskazują środka, nie da się dopasować, dopóki są szkicami: poproś o poprawienie każdego z nich tak, by wskazywał środek, którego amortyzacji dotyczy, w obu wierszach (koszt amortyzacji i umorzenie; z podziałem na środki, jeśli dotyczy kilku), albo o wyjęcie go z pakietu (osobne zaksięgowanie, a potem dopasowanie), zanim pakiet zostanie ponownie przesłany do zatwierdzenia.',
    'fixedAssetWarning.wayOut.again':
      'Potem sporządź amortyzację za miesiąc ponownie.',
    'fixedAssetWarning.wayOut.againInOrder':
      'Potem sporządź amortyzację ponownie za kolejne miesiące według dat, zaczynając od tego.',
    'fixedAssetWarning.laterEntry': '{name} ({date}, {amount})',
    'fixedAssetWarning.laterEntryMatch':
      '{name} ({date}, {amount}, dopasowany)',
    'fixedAssetWarning.register': 'Otwórz Ewidencję środków trwałych',
    'fixedAssetWarning.checked':
      'Tę notę ostatnio sprawdzono {time}. Jest sprawdzana ponownie przy każdym naciśnięciu Zatwierdź.',
    'fixedAssetWarning.checkedDraft': 'Tę notę ostatnio sprawdzono {time}.',
    'fixedAssetWarning.unavailableTitle': 'Nie udało się sprawdzić amortyzacji',
    'fixedAssetWarning.unavailable':
      'Nie udało się sprawdzić, czy ten szkic księguje amortyzację drugi raz. To nie znaczy, że nie ma czego sprawdzać: przed zatwierdzeniem zajrzyj do Ewidencji środków trwałych.',
    'fixedAssetWarning.changed.appeared':
      'Od ostatniego sprawdzenia pojawiło się ostrzeżenie o amortyzacji. Nic nie wysłano: przeczytaj je i naciśnij Zatwierdź ponownie.',
    'fixedAssetWarning.changed.changed':
      'Od ostatniego sprawdzenia ostrzeżenie o amortyzacji się zmieniło. Nic nie wysłano: przeczytaj je i naciśnij Zatwierdź ponownie.',
    'fixedAssetWarning.changed.gone':
      'Od ostatniego sprawdzenia ostrzeżenie o amortyzacji zniknęło. Nic nie wysłano: naciśnij Zatwierdź ponownie, aby kontynuować.',
    'fixedAssetWarning.changed.unavailable':
      'Nie udało się sprawdzić ostrzeżenia o amortyzacji. Nic nie wysłano: przeczytaj notę i naciśnij Zatwierdź ponownie.',
    'fixedAssetWarning.batchIn':
      'Szkice w tym pakiecie, których amortyzacja może zostać zaksięgowana dwa razy ({count}), każdy z notą poniżej:',
    'fixedAssetWarning.batchUnavailable':
      'Szkice, których amortyzacji nie udało się sprawdzić ({count}), każdy z notą poniżej:',
    'receiptDiscount.stock':
      "Rabat z tej faktury dotyczy towaru przyjętego dokumentem {receipt}. Faktura rozlicza go po cenie z przyjęcia i odejmuje rabat od jego kosztu: {inStock} od towaru nadal w magazynie.",
    'receiptDiscount.sold':
      "Rabat z tej faktury dotyczy towaru przyjętego dokumentem {receipt}. Faktura rozlicza go po cenie z przyjęcia i odejmuje rabat od jego kosztu: {sold} od kosztu towaru już sprzedanego.",
    'receiptDiscount.both':
      "Rabat z tej faktury dotyczy towaru przyjętego dokumentem {receipt}. Faktura rozlicza go po cenie z przyjęcia i odejmuje rabat od jego kosztu: {inStock} od towaru nadal w magazynie i {sold} od kosztu towaru już sprzedanego.",
    'receiptDiscount.stockPosted':
      "Rabat z tej faktury dotyczył towaru przyjętego dokumentem {receipt}. Faktura rozliczyła go po cenie z przyjęcia i odjęła rabat od jego kosztu: {inStock} od towaru nadal w magazynie.",
    'receiptDiscount.soldPosted':
      "Rabat z tej faktury dotyczył towaru przyjętego dokumentem {receipt}. Faktura rozliczyła go po cenie z przyjęcia i odjęła rabat od jego kosztu: {sold} od kosztu towaru już sprzedanego.",
    'receiptDiscount.bothPosted':
      "Rabat z tej faktury dotyczył towaru przyjętego dokumentem {receipt}. Faktura rozliczyła go po cenie z przyjęcia i odjęła rabat od jego kosztu: {inStock} od towaru nadal w magazynie i {sold} od kosztu towaru już sprzedanego.",
    'receiptDiscount.row':
      "{item} w {location}: w magazynie {left} z {units}",
    'receiptDiscount.why':
      "Według wietnamskich zasad rachunkowości rabat przy zakupie zmniejsza koszt towaru.",
    'receiptDiscount.corrects':
      "Ten zapis koryguje {invoice}. Ta faktura została zaksięgowana, zanim Pacioli zaczął odejmować rabat przed podatkiem od kosztu towaru, więc jej rabat na towar przyjęty dokumentem {receipt} pozostał na koncie towarów przyjętych, a niezafakturowanych. Ten zapis go rozlicza i odejmuje od towaru nadal w magazynie oraz od kosztu towaru już sprzedanego:",
    'receiptDiscount.correctsPosted':
      "Ten zapis skorygował {invoice}. Ta faktura została zaksięgowana, zanim Pacioli zaczął odejmować rabat przed podatkiem od kosztu towaru, więc jej rabat na towar przyjęty dokumentem {receipt} pozostał na koncie towarów przyjętych, a niezafakturowanych. Ten zapis go rozliczył i odjął od towaru nadal w magazynie oraz od kosztu towaru już sprzedanego:",
    'receiptDiscount.correctionRow':
      "{item} w {location}: {inStock} mniej na {left} z {units} szt. nadal w magazynie, {sold} mniej w koszcie towaru sprzedanego",
    'receiptDiscount.note':
      "Ta nota obciążeniowa przyjmuje z powrotem {rated} jednostek otrzymanych z {receipt} po cenie z przyjęcia: nie wróciły one do dostawcy po cenie pomniejszonej o rabat. Rozlicza więc towary otrzymane, a niezafakturowane po pełnej cenie, a ich rabat wraca do ich kosztu: {where}.",
    'receiptDiscount.notePosted':
      "Ta nota obciążeniowa przyjęła z powrotem {rated} jednostek otrzymanych z {receipt} po cenie z przyjęcia: nie wróciły one do dostawcy po cenie pomniejszonej o rabat. Rozliczyła więc towary otrzymane, a niezafakturowane po pełnej cenie, a ich rabat wrócił do ich kosztu: {where}.",
    'receiptDiscount.noteAtNet':
      "{atNet} jej jednostek wróciło już do dostawcy po cenie pomniejszonej o rabat, więc są przyjmowane z powrotem po tej cenie.",
    'receiptDiscount.whereStock':
      "{inStock} do towarów wciąż w magazynie",
    'receiptDiscount.whereSold':
      "{sold} do kosztu towarów już sprzedanych",
    'receiptDiscount.whereBoth':
      "{inStock} do towarów wciąż w magazynie i {sold} do kosztu towarów już sprzedanych",
    'receiptDiscount.return':
      "Ten zwrot odsyła towary otrzymane z {receipt}, których faktura odjęła rabat od ich kosztu. Najpierw wracają jednostki jeszcze niezafakturowane, po cenie z przyjęcia; potem zafakturowane, po cenie pomniejszonej o rabat:",
    'receiptDiscount.returnPosted':
      "Ten zwrot odesłał towary otrzymane z {receipt}, których faktura odjęła rabat od ich kosztu. Najpierw wróciły jednostki jeszcze niezafakturowane, po cenie z przyjęcia; potem zafakturowane, po cenie pomniejszonej o rabat:",
    'receiptDiscount.returnRow':
      "{item}: {unbilled} niezafakturowanych po {rate}, {billed} zafakturowanych po {net}",
    'receiptDiscount.back':
      "{back} rabatu dotyczy jednostek już odesłanych do dostawcy: zostaje na towarach otrzymanych, a niezafakturowanych, aż nota obciążeniowa przyjmie je z powrotem.",
    'receiptDiscount.preview':
      "Wersja wstępna: zastosowanie zasad wietnamskich w tej sprawie jest jeszcze potwierdzane (VN-Q12).",
    'receiptDiscount.vatBill':
      'VAT z tej faktury, pomniejszony o ewentualny rabat, jest częścią kosztu towaru przyjętego dokumentem {receipt}. Zmiana kosztu: {where}.',
    'receiptDiscount.vatBillPosted':
      'VAT z tej faktury, pomniejszony o ewentualny rabat, jest częścią kosztu towaru przyjętego dokumentem {receipt}. Koszt zmienił się tak: {where}.',
    'receiptDiscount.vatNote':
      'Ta nota obciążeniowa przyjmuje z powrotem {rated} jednostek otrzymanych z {receipt}, a z nimi VAT, który ich faktura dodała do kosztu. Zmiana kosztu: {where}.',
    'receiptDiscount.vatNotePosted':
      'Ta nota obciążeniowa przyjęła z powrotem {rated} jednostek otrzymanych z {receipt}, a z nimi VAT, który ich faktura dodała do kosztu. Koszt zmienił się tak: {where}.',
    'receiptDiscount.vatNoteAtNet':
      '{atNet} jej jednostek wróciło już do dostawcy po cenie z tym VAT, więc są przyjmowane z powrotem po tej cenie.',
    'receiptDiscount.vatInStock':
      '{amount} w towarach nadal w magazynie',
    'receiptDiscount.vatSold':
      '{amount} w koszcie towarów sprzedanych',
    'receiptDiscount.vatIssued':
      '{amount} na {account}',
    'receiptDiscount.vatMade':
      '{count} jednostek zużyto w produkcji: ich część jest w koszcie towarów sprzedanych.',
    'receiptDiscount.vatBack':
      '{back} dotyczy jednostek już odesłanych do dostawcy: zostaje na towarach otrzymanych, a niezafakturowanych, aż nota obciążeniowa przyjmie je z powrotem.',
    'receiptDiscount.vatReturn':
      'Ten zwrot odsyła towary otrzymane z {receipt}, których faktura dodała swój VAT do ich kosztu. Najpierw wracają jednostki jeszcze niezafakturowane, po cenie z przyjęcia; potem zafakturowane, po cenie z VAT:',
    'receiptDiscount.vatReturnPosted':
      'Ten zwrot odesłał towary otrzymane z {receipt}, których faktura dodała swój VAT do ich kosztu. Najpierw wróciły jednostki jeszcze niezafakturowane, po cenie z przyjęcia; potem zafakturowane, po cenie z VAT:',
    'stock.col.balanceQuantity': 'Ilość po',
    'stock.col.balanceValue': 'Wartość po',
    'stock.col.document': 'Dokument',
    'stock.col.refPrice': 'Cena referencyjna',
    'stock.total': 'Razem',
    'stock.asAtMethod': 'Na dzień {date}; wycena: {method}.',
    'stock.toTie': 'Porównaj z księgą',
    'stock.toBalance': 'Stan magazynu',
    'stock.fromDate': 'Od',
    'stock.toDate': 'Do',
    'stock.entries': 'Zapisy magazynowe',
    'keepsCost.title':
      'Późniejsze dokumenty, które zachowują swój koszt',
    'keepsCost.cameIn':
      'Po anulowaniu dokumentu {doc} te dokumenty zachowają koszt, który go uwzględniał:',
    'keepsCost.wentOut':
      'Bez dokumentu {doc} koszt tych dokumentów byłby inny. Zachowują koszt, który mają:',
    'keepsCost.row':
      '{doc}: {cost}.',
    'keepsCost.why.INVOICED':
      'Pozostaje, bo wystawiono do niego fakturę ({invoices}).',
    'keepsCost.why.TILL_SALE':
      'Pozostaje, bo to sprzedaż przy kasie.',
    'keepsCost.why.RETURNED':
      'Pozostaje, bo zwrócono z niego towar.',
    'keepsCost.why.CLOSED':
      'Pozostaje, bo księgi są zamknięte do {date} włącznie.',
    'keepsCost.why.USED_BY':
      'Pozostaje, bo jego towar trafił dalej do dokumentu {by}, który pozostaje.',
    'keepsCost.why.CAME_THROUGH':
      'Pozostaje, bo jego towar przeszedł przez dokument {by}, który pozostaje.',
    'keepsCost.why.GOODS_WENT_OUT':
      'Nie trzeba go wprowadzać ponownie.',
    'keepsCost.showAll':
      'Pokaż wszystkie ({count})',
    'keepsCost.more':
      'Liczba wszystkich: {total}; niewymienione tutaj: {count}.',
    'keepsCost.evensOut':
      'Jeśli koszt jest błędny, wartość pozostałych zapasów jest błędna o tę samą kwotę w drugą stronę, a późniejsza sprzedaż to wyrówna.',
    'keepsCost.noneLeft':
      'Jeśli towaru już nie ma, ta kwota pozostaje na koncie zapasów do następnego przyjęcia. Zapytaj o nią księgowego przed końcem roku.',
    'keepsCost.noJournal':
      'Nie poprawiaj tego zapisem księgowym: konto zapasów przestałoby się zgadzać z zapasami.',
    'keepsCost.yearEnd':
      'Jeśli na koniec roku towar zostanie w magazynie, zapytaj księgowego, czy wydać cały zapas i przyjąć go z powrotem po właściwych cenach.',
    'costsNothing.below':
      '{item} w lokalizacji {location} wychodzi po koszcie 0: zapas ma tam wartość ujemną ({worth}).',
    'costsNothing.belowPosted':
      '{item} w lokalizacji {location} – wydanie po koszcie 0: zapas miał tam wartość ujemną.',
    'costsNothing.madeUp':
      '{item} w lokalizacji {location} wychodzi po koszcie 0: wartość tego towaru pokryła wcześniejszą ujemną wartość zapasu.',
    'costsNothing.madeUpPosted':
      '{item} w lokalizacji {location} – wydanie po koszcie 0: wartość tego towaru pokryła wcześniejszą ujemną wartość zapasu.',
    'costsNothing.several':
      'Te towary wychodzą po koszcie 0:',
    'costsNothing.severalPosted':
      'Te towary wydano po koszcie 0:',
    'costsNothing.belowRow':
      '{item} w lokalizacji {location}: zapas ma tam wartość ujemną ({worth})',
    'costsNothing.belowRowPosted':
      '{item} w lokalizacji {location}: zapas miał tam wartość ujemną',
    'costsNothing.madeUpRow':
      '{item} w lokalizacji {location}: wartość tego towaru pokryła wcześniejszą ujemną wartość zapasu',
    'costsNothing.madeUpRowPosted':
      '{item} w lokalizacji {location}: wartość tego towaru pokryła wcześniejszą ujemną wartość zapasu',
    'costsNothing.noAction':
      'Wyrówna to następne przyjęcie towaru; nie musisz nic robić.',
    'costsNothing.noAmount':
      'Dlatego dokument nie księguje żadnej kwoty.',
    'stock.refPriceHelp':
      'Cena na wydaniu jest tylko referencyjna: księguje się koszt zapasów, widoczny w liniach księgowych.',
    'stock.movement.MaterialIssue': 'Rozchód wewnętrzny',
    'stock.movement.MaterialReceipt': 'Przychód wewnętrzny',
    'stock.movement.MaterialTransfer': 'Przesunięcie',
    'stock.movement.Manufacture': 'Produkcja',
    'stock.valuation.FIFO': 'FIFO (pierwsze weszło, pierwsze wyszło)',
    'stock.valuation.MovingAverage': 'średnia ruchoma',
    // #22: the import source (approver pages) and the CSV imports page.
    'nav.csvImports': 'Importy CSV',
    'importSource.from': 'Zaimportowano z {mapping}',
    'importSource.fromFile': 'Zaimportowano z pliku CSV',
    'importSource.number': 'numer źródłowy {number}',
    'importSource.on': 'dnia {date}',
    'importSource.unsigned':
      'Nie należy do zatwierdzanej treści: odczytane z zapisu importu.',
    'claimReceipts.without.one':
      '{count} z {lines} pozycji nie ma dowodu zakupu (powód w uwagach).',
    'claimReceipts.without.few':
      '{count} z {lines} pozycji nie mają dowodu zakupu (powód w uwagach).',
    'claimReceipts.without.many':
      '{count} z {lines} pozycji nie ma dowodu zakupu (powód w uwagach).',
    'claimReceipts.without.other':
      '{count} z {lines} pozycji nie ma dowodu zakupu (powód w uwagach).',
    'claimReceipts.onlyLine':
      'Jedyna pozycja nie ma dowodu zakupu (powód w uwagach).',
    'claimReceipts.batch.one':
      '{count} rozliczenie ma pozycje bez dowodu zakupu (zobacz dokumenty poniżej).',
    'claimReceipts.batch.few':
      '{count} rozliczenia mają pozycje bez dowodu zakupu (zobacz dokumenty poniżej).',
    'claimReceipts.batch.many':
      '{count} rozliczeń ma pozycje bez dowodu zakupu (zobacz dokumenty poniżej).',
    'claimReceipts.batch.other':
      '{count} rozliczenia ma pozycje bez dowodu zakupu (zobacz dokumenty poniżej).',
    'csvImports.title': 'Importy CSV',
    'csvImports.intro':
      'Agent importuje pliki CSV według zapisanego mapowania (import_csv). Ta strona pokazuje mapowania i to, co zaimportowano; sama niczego nie importuje.',
    'csvImports.mapping': 'Mapowanie',
    'csvImports.allMappings': 'Wszystkie mapowania',
    'csvImports.mappingsTitle': 'Zapisane mapowania',
    'csvImports.noMappings':
      'Nie zapisano jeszcze żadnego mapowania. Agent zapisuje je przez set_csv_mapping.',
    'csvImports.makes': 'Tworzy: {type}',
    'csvImports.type.Party': 'kontrahentów',
    'csvImports.type.Item': 'pozycje',
    'csvImports.type.SalesInvoice': 'faktury sprzedaży (szkice)',
    'csvImports.type.PurchaseInvoice': 'faktury zakupu (szkice)',
    'csvImports.delimiter': 'Separator: {value}',
    'csvImports.delimiter.comma': 'przecinek',
    'csvImports.delimiter.semicolon': 'średnik',
    'csvImports.delimiter.tab': 'tabulator',
    'csvImports.dates': 'daty {format}',
    'csvImports.decimal': 'znak dziesiętny „{sign}”',
    'csvImports.missing':
      'Niezmapowane pola wymagane: {fields}. Import z tym mapowaniem zostanie odrzucony.',
    'csvImports.col.field': 'Pole',
    'csvImports.col.from': 'Źródło',
    'csvImports.col.notes': 'Uwagi',
    'csvImports.fromColumn': 'kolumna „{column}”',
    'csvImports.fromConstant': 'zawsze „{value}”',
    'csvImports.fromEmpty': 'puste',
    'csvImports.inverted': 'znak odwrócony',
    'csvImports.ownDateFormat': 'daty {format}',
    'csvImports.historyTitle': 'Zmiany mapowania {mapping}',
    'csvImports.added': 'Zapisano',
    'csvImports.changed': 'Zmieniono',
    'csvImports.importsTitle': 'Importy',
    'csvImports.importCount.one': '{count} import',
    'csvImports.importCount.few': '{count} importy',
    'csvImports.importCount.many': '{count} importów',
    'csvImports.importCount.other': '{count} importu',
    'csvImports.importCountLatest': 'Ostatnie {count} importów',
    'csvImports.noImports': 'Jeszcze niczego nie zaimportowano.',
    'csvImports.col.when': 'Kiedy',
    'csvImports.col.mapping': 'Mapowanie',
    'csvImports.col.file': 'Plik',
    'csvImports.col.counts': 'Wiersze',
    'csvImports.col.documents': 'Utworzono',
    'csvImports.dryRun': 'Próba',
    'csvImports.noDocuments': 'brak',
    'csvImports.lines.one': '{count} wiersz',
    'csvImports.lines.few': '{count} wiersze',
    'csvImports.lines.many': '{count} wierszy',
    'csvImports.lines.other': '{count} wiersza',
    'csvImports.count.created.one': 'utworzono {count}',
    'csvImports.count.created.few': 'utworzono {count}',
    'csvImports.count.created.many': 'utworzono {count}',
    'csvImports.count.created.other': 'utworzono {count}',
    'csvImports.count.wouldCreate.one': 'do utworzenia: {count}',
    'csvImports.count.wouldCreate.few': 'do utworzenia: {count}',
    'csvImports.count.wouldCreate.many': 'do utworzenia: {count}',
    'csvImports.count.wouldCreate.other': 'do utworzenia: {count}',
    'csvImports.count.existing.one': 'już istniało: {count}',
    'csvImports.count.existing.few': 'już istniało: {count}',
    'csvImports.count.existing.many': 'już istniało: {count}',
    'csvImports.count.existing.other': 'już istniało: {count}',
    'csvImports.count.repeated.one': 'powtórzonych w pliku: {count}',
    'csvImports.count.repeated.few': 'powtórzonych w pliku: {count}',
    'csvImports.count.repeated.many': 'powtórzonych w pliku: {count}',
    'csvImports.count.repeated.other': 'powtórzonych w pliku: {count}',
    'csvImports.count.refused.one': 'odrzuconych: {count}',
    'csvImports.count.refused.few': 'odrzuconych: {count}',
    'csvImports.count.refused.many': 'odrzuconych: {count}',
    'csvImports.count.refused.other': 'odrzuconych: {count}',
    'csvImports.more.one': 'jeszcze {count}',
    'csvImports.more.few': 'jeszcze {count}',
    'csvImports.more.many': 'jeszcze {count}',
    'csvImports.more.other': 'jeszcze {count}',
    // #21: the till (lib/till.ts; the till routes, agent-tools/VIEW.md).
    'nav.till': 'Kasa',
    'nav.tillSell': 'Sprzedaż',
    'nav.tillClose': 'Zamknij kasę',
    'nav.tillSessions': 'Zmiany kasowe',
    'till.title': 'Kasa',
    'till.ownerRun': 'Każdy przy tym ekranie może zatwierdzać.',
    'till.ownerRunNamed': 'Zalogowano jako {name}.',
    'till.ownerRunHelp':
      'Ta kasa jest zalogowana kluczem zatwierdzającego, więc oprócz sprzedaży może też zatwierdzać i księgować. Używaj jej tylko w sklepie prowadzonym przez właściciela i wyloguj się przed odejściem.',
    'till.toClose': 'Zamknij kasę',
    'till.toSessions': 'Zmiany kasowe',
    'till.toTill': 'Wróć do kasy',
    'till.noTill':
      'Nie ma jeszcze żadnej kasy. Kasa to profil POS z kontem gotówkowym i metodami płatności.',
    'till.pick': 'Kasa',
    'till.keys':
      'Klawisze: F2 skanuj lub szukaj · F4 suma · F8 sprzedaż · F9 sprzedaż i wydruk potwierdzenia · Esc czyści wyszukiwanie.',
    'till.sessionLine': 'Zmiana {session}, otwarta {at} przez {cashier}',
    'till.salesCount.one': '{count} sprzedaż',
    'till.salesCount.few': '{count} sprzedaże',
    'till.salesCount.many': '{count} sprzedaży',
    'till.salesCount.other': '{count} sprzedaży',
    'till.open.title': 'Otwórz {till}',
    'till.open.intro':
      'Policz gotówkę w szufladzie. Pacioli porówna ją z tym, co zostawiła ostatnia zmiana: {amount}, stan przy zamknięciu zmiany {session}.',
    'till.open.difference': 'Różnica',
    'till.open.differenceHelp':
      'Różnica jest zapisywana przy otwarciu, nie księgowana. Nic nie jest księgowane, dopóki zamknięcie zmiany nie zostanie zatwierdzone.',
    'till.open.send': 'Otwórz kasę',
    'till.open.introCashOut':
      'Policz gotówkę w szufladzie. Pacioli porówna ją z tym, co zostawiła ostatnia zmiana: {amount}, stan przy zamknięciu zmiany {session} pomniejszony o wypłacone {cashOut}.',
    'till.open.introFirst':
      'Policz gotówkę w szufladzie. To pierwsza zmiana tej kasy, więc nie ma wcześniejszego stanu do porównania.',
    'till.open.leftBy': 'Zostawione przez zmianę {session}',
    'till.open.differsMore':
      'Stan przy otwarciu: o {amount} więcej niż zostawiła zmiana {session} ({expected}). Różnica jest zapisana przy zmianie.',
    'till.open.differsLess':
      'Stan przy otwarciu: o {amount} mniej niż zostawiła zmiana {session} ({expected}). Różnica jest zapisana przy zmianie.',
    'till.diff.more': '{amount} więcej',
    'till.diff.less': '{amount} mniej',
    'till.diff.none': 'Brak',
    'till.session.openingDiffers':
      'Stan przy otwarciu {opening}: o {difference} niż zostawiła zmiana {session} ({expected}).',
    'till.session.openingSame':
      'Stan przy otwarciu {opening}: tyle samo, ile zostawiła zmiana {session}.',
    'till.session.openingFirst':
      'Stan przy otwarciu {opening}: to pierwsza zmiana tej kasy, więc nie ma wcześniejszego stanu do porównania.',
    'till.count.denomination': 'Nominał',
    'till.count.count': 'Ile sztuk',
    'till.count.value': 'Wartość',
    'till.count.total': 'Policzono',
    'till.updating': 'Aktualizowanie sumy…',
    'till.pay.cashReceived': '{method} – otrzymano',
    'till.pay.quick': 'Szybkie kwoty gotówki',
    'till.pay.quickLabel': 'Otrzymano gotówką: {amount}',
    'till.pay.exact': 'Dokładnie {amount}',
    'till.pay.another': 'Zapłać inaczej:',
    'till.count.how': 'Sposób liczenia',
    'till.count.byNote': 'Według nominałów',
    'till.count.byTotal': 'Suma',
    'till.count.totalLabel': 'Policzona gotówka łącznie',
    'till.count.totalBad':
      'Wpisz sumę jako kwotę, bez większej liczby miejsc po przecinku niż ma waluta.',
    'till.count.asTotal': 'Policzono jako sumę: {amount}',
    'till.ownerRunAddCashier': 'Dodaj kasjera',
    'till.ownerRunDismiss': 'Rozumiem',
    'till.clear': 'Wyczyść sprzedaż',
    'till.total.needCustomer': 'Wybierz klienta, aby zobaczyć sumę.',
    'till.total.fixLines':
      'Popraw zaznaczone wyżej pozycje, aby zobaczyć sumę.',
    'till.total.retry':
      'Nie udało się obliczyć sumy. Naciśnij Suma (F4), aby spróbować ponownie.',
    'till.count.totalDigits': 'Wpisz same cyfry, np. 1180000.',
    'till.section.countsTotal': 'Liczenie',
    'till.count.whole': 'Liczba sztuk musi być liczbą całkowitą.',
    'till.scan.label': 'Zeskanuj lub wyszukaj towar',
    'till.scan.results': 'Znalezione towary',
    'till.scan.none': 'Żaden towar nie ma kodu ani nazwy „{code}”.',
    'till.scan.added': 'Dodano: {item}',
    'till.scan.available': 'Dostępne: {quantity} {unit}',
    'till.cart.empty': 'Ta sprzedaż jest jeszcze pusta.',
    'till.cart.line': 'Pozycja {n}',
    'till.cart.quantityOf': 'Ilość: {item}',
    'till.cart.rateOf': 'Cena: {item}',
    'till.cart.discountOf': 'Rabat % na {item}',
    'till.cart.remove': 'Usuń {item}',
    'till.col.item': 'Towar',
    'till.col.quantity': 'Ilość',
    'till.col.rate': 'Cena',
    'till.col.discount': 'Rabat %',
    'till.col.actions': 'Działania',
    'till.col.invoice': 'Faktura',
    'till.col.time': 'Godzina',
    'till.col.customer': 'Klient',
    'till.col.total': 'Razem',
    'till.col.paidBy': 'Zapłacono',
    'till.col.method': 'Metoda',
    'till.col.account': 'Konto',
    'till.col.opening': 'Na otwarcie',
    'till.col.taken': 'Przyjęto',
    'till.col.refunded': 'Zwrócono',
    'till.col.expected': 'Oczekiwane',
    'till.col.session': 'Zmiana',
    'till.col.till': 'Kasa',
    'till.col.cashier': 'Kasjer',
    'till.col.opened': 'Otwarta',
    'till.col.closed': 'Zamknięta',
    'till.col.sales': 'Sprzedaże',
    'till.col.status': 'Stan',
    'till.col.tie': 'Zgodność z księgami',
    'till.issue.empty': 'Najpierw dodaj towar.',
    'till.issue.quantity': 'Ilość musi być liczbą większą od zera.',
    'till.issue.rate': 'Cena musi być liczbą, zero lub więcej.',
    'till.issue.discount': 'Rabat to procent od 0 do 100.',
    'till.issue.stock': 'Dostępne tylko {available} {unit}.',
    'till.customer': 'Klient',
    'till.customerRequiredDefault':
      'Wybierz klienta. Klient domyślny tej kasy to „{name}”.',
    'till.wait.closing':
      'Zmiana {session} jest zamknięta i czeka na zatwierdzenie przez właściciela. Gdy właściciel ją zatwierdzi i zaksięguje, możesz otworzyć własną zmianę.',
    'till.wait.approved':
      'Zamknięcie zmiany {session} jest zatwierdzone. Gdy właściciel je zaksięguje, możesz otworzyć własną zmianę.',
    'till.wait.rejected':
      'Właściciel odrzucił zamknięcie zmiany {session}. Zapytaj go o to: możesz otworzyć własną zmianę, gdy zamknięcie zostanie zatwierdzone i zaksięgowane.',
    'till.wait.closingApprover':
      'Zmiana {session} jest zamknięta. Zatwierdź jej zamknięcie, a następnie je zaksięguj, aby można było ponownie otworzyć kasę.',
    'till.wait.approvedApprover':
      'Zamknięcie zmiany {session} jest zatwierdzone. Zaksięguj je, aby można było ponownie otworzyć kasę.',
    'till.wait.rejectedApprover':
      'Zamknięcie zmiany {session} zostało odrzucone. Popraw błędy, a następnie ponownie poproś o zatwierdzenie na stronie zmiany.',
    'till.wait.reviewClosing': 'Sprawdź zamknięcie ({batch})',
    'till.wait.postClosing': 'Zaksięguj zamknięcie ({batch})',
    'till.wait.openSession': 'Przejdź do zmiany {session}',
    'till.customerDefault':
      'To klient domyślny tej kasy: poproś właściciela o poprawienie go lub ustawienie innego.',
    'till.customerDefaultOwner':
      'To klient domyślny tej kasy: Twój agent może ustawić innego (set_till_settings).',
    'till.wait.sessionOpen':
      'Poprzednia zmiana tej kasy nie jest jeszcze zaksięgowana. Gdy jej zamknięcie zostanie zatwierdzone i zaksięgowane, możesz otworzyć nową.',
    'till.coupon': 'Kod kuponu',
    'till.points': 'Punkty lojalnościowe do wykorzystania',
    'till.paper.title': 'Wprowadzasz papierowe potwierdzenie?',
    'till.paper.number': 'Numer papierowego potwierdzenia',
    'till.paper.soldAt': 'Sprzedano',
    'till.paper.help':
      'Dla sprzedaży zapisanej na papierze, gdy Pacioli było niedostępne: wprowadza się ją w tej zmianie, z datą sprzedaży.',
    'till.price': 'Suma',
    'till.couponNotApplied': 'Kupon {code} nie został zastosowany: {message}',
    'till.pay.title': 'Płatność',
    'till.pay.rest': 'Pozostała kwota',
    'till.pay.due': 'Pozostało do zapłaty: {amount}',
    'till.pay.change': 'Reszta: {amount}',
    'till.pay.nonCashOver':
      'Tylko gotówka może przekroczyć sumę: zmniejsz kwotę kartą lub przelewem.',
    'till.pay.badAmount': 'Któraś kwota nie jest liczbą.',
    'till.sell': 'Sprzedaż',
    'till.sellPrint': 'Sprzedaż i wydruk potwierdzenia',
    'till.draftsOnly':
      'Sprzedaż jest zapisywana jako wersje robocze. Nic nie jest księgowane, dopóki zmiana nie zostanie zamknięta i zatwierdzona.',
    'till.done': 'Zapisano sprzedaż {invoice}. Reszta: {change}.',
    'till.print': 'Drukuj potwierdzenie',
    'till.next': 'Następna sprzedaż',
    'till.receipt.title': 'Potwierdzenie sprzedaży',
    'till.receipt.returnTitle': 'Potwierdzenie zwrotu',
    'till.receipt.number': 'Nr {number}',
    'till.receipt.session': 'zmiana {session}, {till}',
    'till.receipt.customer': 'Klient: {customer}',
    'till.receipt.net': 'Netto',
    'till.receipt.discount': 'Rabat',
    'till.receipt.discountInclTax': 'Rabat z podatkiem',
    'till.receipt.discountInclGst': 'Rabat z GST',
    'till.receipt.tax': 'Podatek',
    'till.receipt.loyalty': 'Punkty lojalnościowe ({points})',
    'till.receipt.total': 'Razem',
    'till.receipt.change': 'Reszta',
    'till.receipt.notInvoice':
      'To potwierdzenie nie jest fakturą VAT ani paragonem fiskalnym.',
    'till.receipt.vatFollows':
      'Faktura VAT (e-faktura) jest wystawiana osobno.',
    'till.receipt.thanks': 'Dziękujemy.',
    'till.sales.title': 'Sprzedaże w tej zmianie',
    'till.sales.none': 'W tej zmianie nie ma jeszcze sprzedaży.',
    'till.sales.return': 'Zwrot',
    'till.sales.paper': 'Papier {number}',
    'till.sales.discard': 'Odrzuć',
    'till.sales.discarded': 'Odrzucona przez {by}: {reason}',
    'till.discard.title': 'Odrzucić sprzedaż {invoice}?',
    'till.discard.body':
      'Wersje robocze jej faktury, płatności i wydania są odrzucane, a kto to zrobił i dlaczego, zostaje zapisane. Sprzedaż z tej samej zmiany cofa się w ten sposób, nie zwrotem.',
    'till.discard.reason': 'Dlaczego',
    'till.discard.reasonNeeded': 'Podaj powód w kilku słowach.',
    'till.discard.send': 'Odrzuć sprzedaż',
    'till.return.title': 'Zwrot wcześniejszej sprzedaży',
    'till.return.notFound':
      'Brak sprzedaży kasowej {invoice} do zwrotu tutaj: sprawdź numer na potwierdzeniu sprzedaży.',
    'till.return.invoice': 'Numer faktury',
    'till.return.find': 'Znajdź',
    'till.return.sameSession':
      '{invoice} to sprzedaż z tej zmiany: zamiast zwrotu odrzuć ją na liście powyżej.',
    'till.return.redeemedPoints':
      'Sprzedaży {invoice} nie można jeszcze zwrócić w Pacioli, bo zapłacono za nią punktami lojalnościowymi.',
    'till.return.redeemedPointsDo':
      'Nie wypłacaj pieniędzy i zapytaj właściciela.',
    'till.return.redeemedPointsDoOwner':
      'Nie wypłacaj pieniędzy.',
    'till.taxSale.what':
      '{invoice} nie można zaksięgować: podatek pozycji {item}, {tax}, jest dla zakupów.',
    'till.taxSale.fix':
      'Poproś agenta o ustawienie podatku pozycji {item} na {takes} (update_item).',
    'till.taxSale.fixPick':
      'Poproś agenta o ustawienie podatku sprzedaży dla pozycji {item} (update_item).',
    'till.taxSale.open':
      'Gdy podatek pozycji będzie poprawny, odrzuć {invoice} na liście poniżej, nabij sprzedaż tu ponownie, a potem zamknij sesję.',
    'till.taxSale.discard':
      'Odrzuć {invoice}, a potem poproś ponownie o zatwierdzenie.',
    'till.taxSale.againHere':
      'Klient już zapłacił: nabij te same pozycje i płatności ({paid}).',
    'till.taxSale.againNext':
      'Kasa jest już przeliczona, więc nabij tę sprzedaż ponownie w następnej sesji: te same pozycje i płatności ({paid}). Klient już zapłacił.',
    'till.taxSale.counts':
      'To przeliczenie wykaże wtedy nadwyżkę {cash}, a następne taki sam brak.',
    'till.taxSale.day':
      'Zachowaj dzień sprzedaży, {day}: otwórz „{paper}” i wpisz go w polu „{field}”.',
    'till.taxSale.clears':
      'Jeśli oba przeliczenia wypadają w różnych miesiącach, każdy miesiąc pokaże własną różnicę. Gdy obie sesje będą zaksięgowane, poproś agenta o zapis na {cash}, który je rozliczy: Wn {debit}, Ma {credit}.',
    'till.taxSale.counted':
      '{invoice} odrzucono po przeliczeniu kasy, bo podatek pozycji {item}, {tax}, dotyczy zakupów.',
    'till.taxSale.paidBy':
      '{amount}: {method}',
    'till.taxSale.button':
      'Odrzuć sprzedaż',
    'till.taxSale.title':
      'Odrzucić sprzedaż {invoice}?',
    'till.taxSale.body':
      'Sprzedaż i jej płatności zostaną usunięte, a kto i dlaczego to zrobił, zostanie zapisane.',
    'till.taxSale.endsApproval':
      'To kończy zatwierdzenie sesji: nic więcej się na jego podstawie nie zaksięguje, a resztę trzeba zatwierdzić ponownie.',
    'till.taxSale.waiting':
      'Razem z nią czekają: {sales}.',
    'till.held.what':
      '{invoice} to zwrot do {sale}, sprzedaży opłaconej punktami lojalnościowymi. Pacioli nie może jeszcze zaksięgować takiego zwrotu. Wypłacono za niego {paid}, z tego {over} za dużo.',
    'till.held.whatOver':
      '{invoice} to zwrot do {sale}, w którym oddano więcej, niż zapłacono za ten towar, więc nie da się go zaksięgować. Wypłacono za niego {paid}, z tego {over} za dużo.',
    'till.held.whatStale':
      '{invoice} to zwrot do {sale}. Wypłacono za niego {paid}, ale przy obecnych pozostałych zwrotach do {sale} daje {now}, więc nie da się go zaksięgować tak, jak go zatwierdzono.',
    'till.held.staleThen':
      'Po odrzuceniu zrób zwrot jeszcze raz na następnej zmianie, z tą samą metodą wypłaty. Nowy zwrot da {now}. Klient ma już {paid}: wypłać tylko {more}. Jeśli to była gotówka, przy następnym liczeniu będzie jej za dużo o {paid}, bo te pieniądze już wyszły z szuflady.',
    'till.held.staleThenNothing':
      'Po odrzuceniu zrób zwrot jeszcze raz na następnej zmianie, z tą samą metodą wypłaty. Nowy zwrot da {now}. Nic nie wypłacaj: klient ma już {paid}. Jeśli to była gotówka, przy następnym liczeniu będzie jej za dużo o {now}, bo te pieniądze już wyszły z szuflady.',
    'till.changed.what':
      '{invoice}, zwrot do {sale}, wypłacono w kwocie {paid}, ale teraz daje {now}, na przykład dlatego, że odrzucono wcześniejszy zwrot do {sale} z tej zmiany. Nie da się go zaksięgować w tej postaci.',
    'till.changed.handOver':
      'Odrzuć go i zrób jeszcze raz przed zamknięciem zmiany. Klient ma już {paid}: wypłać tylko {more}.',
    'till.changed.whatPoints':
      '{invoice}, zwrot do {sale}, daje teraz {now}, a nie {saved} z paragonu, na przykład dlatego, że odrzucono wcześniejszy zwrot do {sale} z tej zmiany. Kwota, {paid}, jest ta sama. Nie da się go zaksięgować w tej postaci.',
    'till.changed.pointsToo':
      'Zmieniają się też punkty lojalnościowe: teraz {now}, a nie {saved} z paragonu.',
    'till.changed.samePoints':
      'Odrzuć go i zrób jeszcze raz przed zamknięciem zmiany, żeby paragon zgadzał się z punktami klienta. Nic nie wypłacaj.',
    'till.changed.short':
      'Odrzuć go i zrób jeszcze raz przed zamknięciem zmiany. Nic nie wypłacaj: klient ma już o {short} więcej, niż daje zwrot, więc przy liczeniu gotówki zabraknie tej kwoty.',
    'till.held.overThen':
      'Po odrzuceniu zrób zwrot jeszcze raz, z tą samą metodą wypłaty, aby był w księgach. Nic nie wypłacaj: klient ma już pieniądze. Jeśli to była gotówka, przy następnym liczeniu będzie jej za dużo o kwotę nowego zwrotu.',
    'till.held.outsidePositive':
      'Z tego {amount} wypłacono inaczej niż z kasy ({method}). Odrzucenie tego nie księguje. Potem zrób zwrot jeszcze raz, tylko jeden raz, z wypłatą metodą {method}. Klient ma już te pieniądze: wypłać tylko to, o ile nowy zwrot jest wyższy. Jeśli nowy zwrot jest niższy, zaksięguj różnicę, gdy pojawi się pozycja na wyciągu bankowym, albo zapisem, który zatwierdzi właściciel.',
    'till.held.inBatchPositive':
      '{invoice} w tym pakiecie to zwrot do {sale} zapisany z dodatnią ilością, więc rabat i podatek liczą się w złą stronę. Nie da się go zaksięgować, więc ten pakiet nie zaksięguje wszystkich dokumentów.',
    'till.held.positiveThen':
      'Po odrzuceniu zrób zwrot jeszcze raz, z tą samą metodą wypłaty, aby był w księgach. Klient ma już {paid}: wypłać tylko to, o ile nowy zwrot jest wyższy. Jeśli to była gotówka, przy następnym liczeniu będzie jej za dużo, bo te pieniądze wyszły z kasy już wcześniej.',
    'till.held.whatPositive':
      '{invoice} to zwrot do {sale} zapisany z dodatnią ilością, więc rabat i podatek liczą się w złą stronę i nie da się go zaksięgować. Wypłacono za niego {paid}.',
    'till.held.askOwner':
      'Poproś właściciela o jego odrzucenie.',
    'till.held.discard':
      'Odrzuć {invoice}, a potem zamknij zmianę. To, co wypłacono gotówką, pokaże się przy liczeniu jako brak.',
    'till.held.discardAsk':
      'Odrzuć {invoice}, a potem ponownie poproś o zatwierdzenie. To, co wypłacono gotówką, pokaże się jako brak.',
    'till.held.post':
      'Zaksięguj zatwierdzoną partię: zatrzyma się na {invoice}. Potem odrzuć {invoice} na stronie tej zmiany.',
    'till.held.keyReplaced':
      'Obecny klucz zatwierdzającego nie może sprawdzić zatwierdzenia tej zmiany, a nie zapisano, którym kluczem ją zatwierdzono. Dlatego jej pakietu nie da się zaksięgować, a {invoice} nie da się odrzucić. Tej zmiany nie można jeszcze zakończyć.',
    'till.held.overKeyReplaced':
      'Obecny klucz nie może sprawdzić zatwierdzenia tej zmiany, więc nic z niej nie da się zaksięgować, a {invoice} nie można odrzucić. Tej zmiany nie można jeszcze zakończyć.',
    'till.outsideBooks':
      'Wypłacono {amount} ({method}) za {sale}. Zwrotu {invoice} nie dało się zaksięgować i został odrzucony, a to nie księguje tej wypłaty.',
    'till.outsideBooks.record':
      'Jeśli nie ma tego jeszcze w księgach, zaksięguj to, gdy pojawi się pozycja na wyciągu bankowym, albo zapisem, który zatwierdzi właściciel.',
    'till.outsideBooks.cash':
      'Wypłacono {amount} gotówką za {sale}. Zwrotu {invoice} nie dało się zaksięgować i został odrzucony, więc w księgach nie widać oddanego towaru.',
    'till.outsideBooks.again':
      'Jeśli zwrotu jeszcze nie zrobiono ponownie, zrób go jeszcze raz, tylko jeden raz, z wypłatą metodą {method}. Nic nie wypłacaj: klient ma już pieniądze.',
    'till.outsideBooks.againCash':
      'Jeśli zwrotu jeszcze nie zrobiono ponownie, zrób go jeszcze raz, tylko jeden raz, z wypłatą w gotówce. Nic nie wypłacaj: klient ma już pieniądze.',
    'till.outsideBooks.againPositiveCash':
      'Jeśli zwrotu jeszcze nie zrobiono ponownie, zrób go jeszcze raz, tylko jeden raz, z wypłatą w gotówce. Klient ma już {amount}: wypłać tylko to, o ile nowy zwrot jest wyższy.',
    'till.outsideBooks.againPositive':
      'Jeśli zwrotu jeszcze nie zrobiono ponownie, zrób go jeszcze raz, tylko jeden raz, z wypłatą metodą {method}. Klient ma już {amount}: wypłać tylko to, o ile nowy zwrot jest wyższy.',
    'till.outsideBooks.madeAgain':
      'Zrobiono go ponownie jako {again}. Jeśli pozostałych {over} nie ma jeszcze w księgach, zaksięguj je, gdy pojawi się pozycja na wyciągu bankowym, albo zapisem, który zatwierdzi właściciel.',
    'till.outsideBooks.otherWay':
      'Zrobiono go ponownie jako {again}, ale z inną metodą płatności niż ta, którą wypłacono pieniądze. Musi to poprawić właściciel albo księgowy.',
    'till.outsideBooks.cashAgain':
      '{invoice} zrobiono ponownie jako {again}.',
    'till.outsideBooks.againStale':
      'Jeśli zwrotu jeszcze nie zrobiono ponownie, zrób go jeszcze raz, tylko jeden raz, z wypłatą metodą {method}: da {now}. Klient ma już {amount}: wypłać tylko {more}.',
    'till.outsideBooks.againStaleCash':
      'Jeśli zwrotu jeszcze nie zrobiono ponownie, zrób go jeszcze raz, tylko jeden raz, z wypłatą w gotówce: da {now}. Klient ma już {amount}: wypłać tylko {more}.',
    'till.outsideBooks.againStaleNothing':
      'Jeśli zwrotu jeszcze nie zrobiono ponownie, zrób go jeszcze raz, tylko jeden raz, z wypłatą metodą {method}: da {now}. Nic nie wypłacaj: klient ma już {amount}.',
    'till.outsideBooks.againStaleNothingCash':
      'Jeśli zwrotu jeszcze nie zrobiono ponownie, zrób go jeszcze raz, tylko jeden raz, z wypłatą w gotówce: da {now}. Nic nie wypłacaj: klient ma już {amount}.',
    'till.outsideBooks.staleOverCash':
      'Przy następnym liczeniu gotówki będzie jej za dużo o {over}, bo te pieniądze już wyszły z szuflady.',
    'till.outsideBooks.over':
      'Pozostałe {over} zaksięguj, gdy pojawi się pozycja na wyciągu bankowym, albo zapisem, który zatwierdzi właściciel.',
    'till.outsideBooks.overCash':
      'Przy następnym liczeniu gotówki będzie za dużo o kwotę nowego zwrotu.',
    'till.held.outside':
      'Z tego {amount} wypłacono inaczej niż z kasy ({method}). Odrzucenie tego nie księguje: jeśli nie ma tego jeszcze w księgach, zaksięguj to, gdy pojawi się pozycja na wyciągu bankowym, albo zapisem, który zatwierdzi właściciel.',
    'till.held.outsideOver':
      'Z tego {amount} wypłacono inaczej niż z kasy ({method}). Odrzucenie tego nie księguje. Potem zrób zwrot jeszcze raz, tylko jeden raz, z wypłatą metodą {method}. Nic nie wypłacaj: klient ma już pieniądze. Pozostałe {over} zaksięguj, gdy pojawi się pozycja na wyciągu bankowym, albo zapisem, który zatwierdzi właściciel.',
    'till.held.discardKeyReplaced':
      'Tę zmianę zatwierdzono kluczem, który od tego czasu zastąpiono, więc na podstawie tego zatwierdzenia nic się nie zaksięguje. Odrzucenie {invoice} kończy je na dobre, nawet jeśli stary klucz wróci. Potem ponownie poproś o zatwierdzenie: reszta wymaga nowego.',
    'till.held.discarded':
      'Odrzucono {invoice}. Nie udało się ponownie wczytać zmiany.',
    'till.held.inBatch':
      '{invoice} w tym pakiecie to zwrot do {sale}, sprzedaży opłaconej punktami lojalnościowymi. Pacioli nie może jeszcze zaksięgować takiego zwrotu, więc ten pakiet nie zaksięguje wszystkich dokumentów.',
    'till.held.inBatchOver':
      '{invoice} w tym pakiecie to zwrot do {sale}, który oddaje więcej, niż zapłacono za ten towar. Nie da się go zaksięgować, więc ten pakiet nie zaksięguje wszystkich dokumentów.',
    'till.held.inBatchReject':
      'Odrzuć ten pakiet, a potem odrzuć {invoice} na stronie zmiany.',
    'till.held.inBatchPost':
      'Najpierw zaksięguj ten pakiet: zatrzyma się na {invoice}. Potem odrzuć {invoice} na stronie zmiany.',
    'till.held.inBatchSession':
      'Strona zmiany mówi, co zrobić dalej.',
    'till.held.openSession':
      'Otwórz zmianę {session}',
    'till.held.after':
      'Najpierw odrzuć {first}. Potem będzie można odrzucić tutaj także {invoice}.',
    'till.held.openBatch': 'Otwórz pakiet {batch}',
    'till.held.reject':
      'Odrzuć partię tej zmiany, a potem odrzuć {invoice} na stronie tej zmiany.',
    'till.held.button':
      'Odrzuć zwrot',
    'till.held.title':
      'Odrzucić zwrot {invoice}?',
    'till.held.body':
      'Zwrot i jego wypłata zostaną usunięte, a kto to zrobił i dlaczego, zostanie zapisane. Kwotę {paid} już wypłacono. Jeśli gotówką, pokaże się jako brak.',
    'till.held.bodyApproved':
      'Zwrot i jego wypłata zostaną usunięte, a kto to zrobił i dlaczego, zostanie zapisane. To kończy zatwierdzenie zmiany: nic więcej się na jego podstawie nie zaksięguje, a reszta wymaga nowego. Kwotę {paid} już wypłacono. Jeśli gotówką, pokaże się jako brak.',
    'till.held.bodyKeyReplaced':
      'Zwrot i jego wypłata zostaną usunięte, a kto to zrobił i dlaczego, zostanie zapisane. To kończy zatwierdzenie zmiany na dobre, nawet jeśli stary klucz wróci: nic więcej się na jego podstawie nie zaksięguje, a reszta wymaga nowego. Kwotę {paid} już wypłacono. Jeśli gotówką, pokaże się jako brak.',
    'till.return.notPosted':
      '{invoice} nie jest jeszcze zaksięgowana. Zwrot będzie możliwy, gdy zamknięcie jej zmiany zostanie zatwierdzone i zaksięgowane.',
    'till.return.of': 'Zwrot do {invoice} ({customer})',
    'till.return.sold': 'Sprzedano',
    'till.return.returnable': 'Można zwrócić',
    'till.return.quantity': 'Zwrot',
    'till.return.quantityOf': 'Ilość do zwrotu: {item}',
    'till.return.tooMany':
      'Któraś ilość przekracza to, co można zwrócić, albo nie jest liczbą.',
    'till.return.refundBy': 'Zwrot pieniędzy',
    'till.return.send': 'Zapisz zwrot',
    'till.return.byPacioli':
      'Pacioli oblicza kwotę zwrotu z cen, rabatów i podatków pierwotnej sprzedaży.',
    'till.notRecorded.title': 'Nie zapisano: brak połączenia z Pacioli',
    'till.notRecorded.body':
      'Pacioli nie odpowiedziało, więc {what} może nie być zapisana. Wszystko, co wpisano, nadal tu jest.',
    'till.notRecorded.what.sale': 'ta sprzedaż',
    'till.notRecorded.what.open': 'zmiana (otwarcie)',
    'till.notRecorded.what.close': 'zmiana (zamknięcie)',
    'till.notRecorded.what.discard': 'operacja odrzucenia',
    'till.notRecorded.what.return': 'ta pozycja zwrotu',
    'till.notRecorded.same':
      'Spróbuj ponownie wysyła dokładnie to samo żądanie. Jeśli dotarło już do Pacioli, nie zostanie zapisane dwa razy.',
    'till.notRecorded.paper':
      'Jeśli Pacioli pozostaje niedostępne, wypisz papierowe potwierdzenie i wprowadź je później w tej zmianie.',
    'till.notRecorded.detail': 'Co się stało: {detail}',
    'till.notRecorded.key': 'Żądanie {key}',
    'till.notRecorded.retry': 'Spróbuj ponownie',
    // #79: a till's refusal read again (a wait, not an error).
    'till.wait.retry': 'Spróbuj ponownie',
    'till.wait.toTill': 'Przejdź do kasy',
    'till.notRecorded.trying': 'Próbuję…',
    'till.close.title': 'Zamknij kasę',
    'till.close.none': 'Żadna zmiana nie jest otwarta.',
    'till.close.pick': '{session}: {till}, {cashier}',
    'till.close.notOpen': 'Ta zmiana nie jest już otwarta: {status}.',
    'till.close.toBatch': 'Jej zatwierdzenie {batch}',
    'till.close.expected': 'Oczekiwane, według metody płatności',
    'till.close.nonCash':
      'Kwoty kartą i przelewem są sprawdzane z wyciągiem bankowym, nie liczone tutaj.',
    'till.close.count': 'Policz gotówkę',
    'till.close.cashOutTo': 'Wypłać gotówkę do',
    'till.close.noCashOut': 'Bez wypłaty gotówki',
    'till.close.cashOutAmount': 'Wypłacana kwota',
    'till.close.cashOutBad': 'Wypłacana kwota nie jest liczbą.',
    'till.close.cashOutAccount': 'Wybierz, dokąd trafia gotówka.',
    'till.close.cashOutMore': 'Wypłacono więcej, niż policzono.',
    'till.close.check': 'Sprawdź stan',
    'till.close.ownerCounts':
      'To zmiana kasjera: {cashier}',
    'till.close.ownerCountsSecond':
      'Jeśli policzysz gotówkę i zamkniesz tę zmianę, zostaniesz zapisany(-a) razem z kasjerem ({cashier}) jako autor prośby. Ta firma wymaga drugiego zatwierdzającego, więc nie będziesz móc jej zatwierdzić: musi to zrobić inny zatwierdzający. Jeśli {cashier} może się jeszcze zalogować, niech sam(a) zamknie zmianę. Jeśli nie ma innego zatwierdzającego, właściciel może go dodać na stronie „Loginy” albo wyłączyć ten wymóg w Ustawieniach, przed zamknięciem lub po nim.',
    'till.close.ownerCountsSelf':
      'To zmiana kasjera: {cashier}. Jeśli policzysz gotówkę i zamkniesz tę zmianę, zostaniesz zapisany(-a) razem z kasjerem ({cashier}) jako autor prośby. Nadal możesz ją zatwierdzić; zostanie to zapisane jako zatwierdzenie własnej pracy.',
    'till.close.ownerCountsUnknown':
      'To zmiana kasjera: {cashier}. Jeśli policzysz gotówkę i zamkniesz tę zmianę, zostaniesz zapisany(-a) razem z kasjerem ({cashier}) jako autor prośby. Jeśli ta firma wymaga drugiego zatwierdzającego, nie będziesz móc jej zatwierdzić.',
    'till.close.whoApproves':
      'Zamknięcie prosi o jedno zatwierdzenie całej zmiany. Może go udzielić każdy przy tym ekranie; jeśli firma wymaga drugiego zatwierdzającego, musi to zrobić ktoś inny.',
    'till.close.send': 'Zamknij i poproś o zatwierdzenie',
    'till.close.confirmTitle': 'Zamknąć zmianę {session}?',
    'till.close.confirmBody':
      'Zmiana kończy się teraz: sprzedaż po tej chwili trafia do następnej zmiany. Pacioli przygotuje polecenie księgowania zamknięcia i poprosi o jedno zatwierdzenie wersji roboczych zmiany.',
    'till.close.confirmSend': 'Zamknij zmianę',
    'till.section.title': 'Zmiana kasowa',
    'till.section.preview': 'Podgląd: co pokaże zatwierdzenie',
    'till.section.previewHelp':
      'Obliczone teraz z wersji roboczych zmiany. Zatwierdzenie pokazuje to, co zostanie zapisane przy prośbie.',
    'till.section.fromSnapshots':
      'Obliczone z zapisanych dokumentów i podpisanych stanów, nie z ekranu kasy.',
    'till.section.who': 'Zmiana {session} · {till} · kasjer {cashier}',
    'till.section.when': '{from} – {to}',
    'till.section.over': 'Nadwyżka gotówki: {amount}',
    'till.section.short': 'Niedobór gotówki: {amount}',
    'till.section.pointsReturn':
      'Wypłacono {paid} za {sale}, sprzedaż opłaconą punktami lojalnościowymi; {over} za dużo. Zwrotu {invoice} nie dało się zaksięgować i został odrzucony, więc w kasie brakuje {cash}.',
    'till.section.pointsReturnNotCash':
      'Wypłacono {paid} za {sale}, sprzedaż opłaconą punktami lojalnościowymi; {over} za dużo. Zwrotu {invoice} nie dało się zaksięgować i został odrzucony.',
    'till.section.overReturn':
      'Wypłacono {paid} za towar z {sale}; {over} za dużo. Zwrotu {invoice} nie dało się zaksięgować i został odrzucony, więc w kasie brakuje {cash}.',
    'till.section.overReturnNotCash':
      'Wypłacono {paid} za towar z {sale}; {over} za dużo. Zwrotu {invoice} nie dało się zaksięgować i został odrzucony.',
    'till.section.pointsReturnCounted':
      'Te kwoty nadal uwzględniają {invoice}, zwrot do {sale}, którego nie dało się zaksięgować i który odrzucono, więc nie są już aktualne. Wypłacono za niego {paid}, w tym {over} za dużo.',
    'till.section.even': 'Policzona gotówka równa się oczekiwanej.',
    'till.section.sales': 'Sprzedaże',
    'till.section.salesCount.one': '{count} sprzedaż',
    'till.section.salesCount.few': '{count} sprzedaże',
    'till.section.salesCount.many': '{count} sprzedaży',
    'till.section.salesCount.other': '{count} sprzedaży',
    'till.section.returns': 'Zwroty',
    'till.section.returnsCount.one': '{count} zwrot',
    'till.section.returnsCount.few': '{count} zwroty',
    'till.section.returnsCount.many': '{count} zwrotów',
    'till.section.returnsCount.other': '{count} zwrotu',
    'till.section.discounts': 'Rabaty',
    'till.section.taxes': 'Podatki',
    'till.section.loyalty': 'Wykorzystane punkty',
    'till.section.loyaltyValue': '{points} · {amount}',
    'till.points.one': '{n} pkt',
    'till.points.few': '{n} pkt',
    'till.points.many': '{n} pkt',
    'till.points.other': '{n} pkt',
    'till.section.byMethod': 'Według metody płatności',
    'till.section.cash': 'Gotówka',
    'till.section.opening': 'Stan na otwarcie',
    'till.section.cashTaken': 'Przyjęta gotówka',
    'till.section.cashRefunded': 'Zwrócona gotówka',
    'till.section.expected': 'Oczekiwane w szufladzie',
    'till.section.closing': 'Stan na zamknięcie',
    'till.section.difference': 'Różnica (policzono − oczekiwane)',
    'till.section.entryOver':
      'Polecenie księgowania zamknięcia zapisuje nadwyżkę {amount} na koncie {account}.',
    'till.section.entryShort':
      'Polecenie księgowania zamknięcia zapisuje niedobór {amount} na koncie {account}.',
    'till.section.cashOut': 'Wypłacono {amount} do {account}.',
    'till.section.counts': 'Stany według nominałów',
    'till.problem.title':
      'Ta część kasowa się nie sumuje. Nie zatwierdzaj jej; poproś o sprawdzenie zmiany.',
    'till.problem.openingCount':
      'Nominały stanu na otwarcie nie sumują się do jego kwoty.',
    'till.problem.closingCount':
      'Nominały stanu na zamknięcie nie sumują się do jego kwoty.',
    'till.problem.expected':
      'Oczekiwana gotówka nie jest równa stanowi na otwarcie plus przyjęta minus zwrócona gotówka.',
    'till.problem.difference':
      'Różnica nie jest równa stanowi na zamknięcie minus oczekiwana gotówka.',
    'till.problem.overShort':
      'Nadwyżka lub niedobór w poleceniu księgowania zamknięcia nie jest równa różnicy.',
    'till.status.open': 'Otwarta',
    'till.status.closingRequested': 'Czeka na zatwierdzenie',
    'till.status.approved': 'Zatwierdzona',
    'till.status.posted': 'Zaksięgowana',
    'till.status.rejected': 'Odrzucona',
    'till.sessions.title': 'Zmiany kasowe',
    'till.sessions.intro':
      'Każda zmiana od otwarcia do zamknięcia, jej zatwierdzenie i, po zaksięgowaniu, czy księgi zgadzają się z tym, co zatwierdzono.',
    'till.sessions.intro.owner': 'Każda zmiana od otwarcia do zamknięcia, jej zatwierdzenie i czy to, co trafiło do ksiąg, zgadza się z tym, co zatwierdzono.',
    'till.sessions.status': 'Stan',
    'till.sessions.all': 'Wszystkie',
    'till.sessions.none': 'Brak zmian kasowych.',
    'till.sessions.count.one': '{count} zmiana',
    'till.sessions.count.few': '{count} zmiany',
    'till.sessions.count.many': '{count} zmian',
    'till.sessions.count.other': '{count} zmiany',
    'till.sessions.noneFiltered': 'Brak zmian kasowych o tym stanie',
    'till.session.title': 'Zmiana kasowa {session}',
    'till.tie.notYet': 'Jeszcze nie zaksięgowana',
    'till.tie.ties': 'Zgodne',
    'till.tie.differs': 'Różnica',
    'till.tie.tiesLong':
      'Księgi zgadzają się z tym, co zatwierdzono dla tej zmiany, co do grosza.',
    'till.tie.differsLong':
      'Księgi nie zgadzają się z tym, co zatwierdzono dla tej zmiany.',
    'till.tie.differsHelp':
      'Każda różnica jest pokazana poniżej. Zwykle to zapis wprowadzony ręcznie na konta kasy po zmianie.',
    'till.tie.notYetLong':
      'Księgi są porównywane ze zmianą, gdy jej partia zostanie zaksięgowana.',
    'till.tie.what': 'Pozycja',
    'till.tie.approved': 'Zatwierdzono',
    'till.tie.ledger': 'Księgi',
    'till.tie.difference': 'Różnica',
    'till.tie.row.sales': 'Faktury sprzedaży',
    'till.tie.row.returns': 'Zwroty',
    'till.tie.row.method': '{method} ({account})',
    'till.tie.row.cashAccount': 'Konto gotówkowe kasy {account}',
    // r29: the core's shapes (master 87daa889).
    'till.tie.row.overShort': 'Nadwyżka/niedobór gotówki {account}',
    'till.tie.row.cashOut': 'Gotówka wypłacona na {account}',
    'till.tie.row.tax': 'Podatek {account}',
    'till.return.pointsSale':
      'Sprzedaż {invoice} opłacono częściowo lub w całości punktami lojalnościowymi. Pacioli wylicza, ile zwrócić i ile punktów wraca do klienta: sprawdź to, zanim cokolwiek wydasz.',
    'till.return.check':
      'Sprawdź, ile zwrócić',
    'till.return.figures':
      'Zwróć {amount} ({method}) i oddaj {points}.',
    'till.return.figuresNothing':
      'Nie zwracaj pieniędzy, oddaj {points}.',
    'till.return.figuresCredited':
      '{amount} z tego zamiast tego zmniejsza dług klienta.',
    'till.return.figuresChanged':
      'Kwoty zmieniły się od czasu ich pokazania. Nic nie zapisano: sprawdź nowe i zapisz zwrot ponownie.',
    'till.return.confirm':
      'Zapisz zwrot na tych kwotach',
    'till.refusal.RETURN_POINTS_SALE_TWICE':
      'Jedna ze zmian ma już niezaksięgowany zwrot tej sprzedaży, opłaconej punktami lojalnościowymi. Nic nie zapisano: nie wypłacaj pieniędzy. Resztę zwróć, gdy ta zmiana zostanie zaksięgowana.',
    'till.return.pointsInOtherSession':
      'Sprzedaż {invoice} opłacono punktami lojalnościowymi, a zmiana {session} ma jej zwrot ({earlier}), jeszcze niezaksięgowany. Resztę zwróć tutaj, gdy tamta zmiana zostanie zaksięgowana.',
    'till.refusal.RETURN_PREVIEW_NEEDED':
      'Najpierw sprawdź, ile zwrócić. Nic nie zapisano: jeszcze nie wypłacaj pieniędzy.',
    'till.refusal.RETURN_PREVIEW_CHANGED':
      'Kwoty zwrotu zmieniły się od czasu ich pokazania. Nic nie zapisano: jeszcze nie wypłacaj pieniędzy, sprawdź nowe kwoty i zapisz zwrot ponownie.',
    'till.receipt.loyaltyBack':
      'Zwrócone punkty lojalnościowe ({points})',
    'till.receipt.loyaltyWorth':
      'Punkty lojalnościowe ({points}, warte {worth} z podatkiem)',
    'till.receipt.loyaltyBackWorth':
      'Zwrócone punkty lojalnościowe ({points}, warte {worth} z podatkiem)',
    'till.section.loyaltyBack':
      'Zwrócone punkty',
    'till.tie.row.loyalty':
      'Punkty lojalnościowe {account}',
    'till.tie.row.loyaltyPoints':
      'Punkty lojalnościowe (w punktach)',
    'till.session.closedBy': 'Policzył i zamknął: {name}, {at}.',
    'till.session.cashAccount': 'Konto gotówki: {account}.',
    'till.session.superseded':
      'Pakiet {batch} zastąpiono nowszym wnioskiem i nie można go już rozstrzygnąć. Do rozstrzygnięcia:',
    'till.session.asked': 'Ponownie poproszono o zatwierdzenie:',
    'till.session.requestAgain': 'Poproś ponownie o zatwierdzenie',
    'till.session.asksAgain':
      'Osoba, która zamknęła tę zmianę: {name}. Jeśli teraz Ty ponownie poprosisz o zatwierdzenie, obie osoby zostaną zapisane jako autorzy prośby.',
    'till.session.counted':
      'Gotówkę policzył(a): {name}. Kasjer tej zmiany: {cashier}. Obie te osoby i zatwierdzający, który poprosi ponownie, zostaną zapisane jako autorzy prośby.',
    'till.session.asksAgainSecond':
      'Ta firma wymaga drugiego zatwierdzającego, więc żadna z tych osób nie może jej zatwierdzić: musi to zrobić ktoś trzeci. Jeśli zamiast Ciebie poprosi {name}, Ty możesz zatwierdzić.',
    'batch.secondNow':
      '{name} – ta osoba przygotowała tę prośbę i sama ją zatwierdziła, a firma wymaga teraz drugiego zatwierdzającego. Dlatego pakietu nie można zaksięgować.',
    'batch.secondNowStep':
      'Jeśli jest inny zatwierdzający, poproś ponownie o zatwierdzenie na stronie zmiany. Ta osoba zatwierdzi nową prośbę.',
    'batch.secondNowAlone':
      'Jeśli nie ma innego zatwierdzającego, na razie nie proś ponownie. {rest}',
    'batch.secondNowOff':
      'Właściciel może dodać zatwierdzającego na stronie „Loginy” albo wyłączyć wymóg drugiego zatwierdzającego w Ustawieniach: po wyłączeniu ten pakiet można zaksięgować bez zmian. Gdy zastąpi go nowsza prośba, nie da się go już zaksięgować.',
    'batch.secondNowHeld':
      'Pakiet zawiera też zwrot, którego nie można zaksięgować. Właściciel może wyłączyć wymóg drugiego zatwierdzającego w Ustawieniach, zaksięgować ten pakiet do tego zwrotu i odrzucić zwrot.',
    'till.session.secondNow':
      '{name} – ta osoba przygotowała prośbę dla tej zmiany i sama ją zatwierdziła, a firma wymaga teraz drugiego zatwierdzającego. Dlatego nie można jej zaksięgować. Jeśli jest inny zatwierdzający, poproś ponownie, a ta osoba zatwierdzi nową prośbę. Stara zostanie odłożona.',
    'batch.requestedAt':
      'Data prośby: {at}',
    'own.refused.secondCashiers':
      'Ta firma wymaga drugiego zatwierdzającego, a to Ty policzyłeś(-aś) tę kasę lub poprosiłeś(-aś) o zatwierdzenie: musi zatwierdzić ktoś inny. Nic nie zostało zatwierdzone ani zaksięgowane.',
    'own.note.bothWayOutAsked':
      'Najpierw odrzuć ten pakiet. Potem {name} (przy kasie) lub {counted} ponownie prosi o zatwierdzenie na stronie zmiany, a Ty możesz zatwierdzić tamten pakiet.',
    'own.note.bothWayOutCounted':
      'Najpierw odrzuć ten pakiet. Potem {name} (przy kasie) lub Ty ponownie prosisz o zatwierdzenie na stronie zmiany, a tamten pakiet może zatwierdzić {second}.',
    'till.session.cantYou':
      'Ta firma wymaga drugiego zatwierdzającego, więc nie możesz jej zatwierdzić: musi to zrobić inny zatwierdzający.',
    'till.session.cantBoth':
      'Ta firma wymaga drugiego zatwierdzającego: jeśli poprosisz Ty, zatwierdzić nie będzie mógł nikt z Was: ani Ty, ani {name}.',
    'till.session.wayEither':
      'Niech zamiast Ciebie poprosi {cashier} (przy kasie) lub {name}. Wtedy Ty możesz zatwierdzić.',
    'till.session.wayCounter':
      'Niech zamiast Ciebie poprosi {name}. Wtedy Ty możesz zatwierdzić.',
    'till.session.wayCashier':
      'Niech {cashier} zaloguje się przy kasie i poprosi zamiast Ciebie. Wtedy Ty możesz zatwierdzić.',
    'till.session.wayRejectFirst':
      'Aby zatwierdzić samodzielnie, najpierw odrzuć oczekującą prośbę. Potem {cashier} może zalogować się przy kasie i poprosić, a Ty możesz zatwierdzić tamtą prośbę.',
    'till.session.wayAskThenReject':
      'Aby zatwierdzić samodzielnie, poproś, a potem odrzuć nową prośbę. Wtedy {cashier} może zalogować się przy kasie i poprosić, a Ty możesz zatwierdzić tamtą prośbę.',
    'till.session.wayStuck':
      'Jeśli {cashier} nadal może zalogować się przy kasie, możesz zatwierdzić samodzielnie: poproś, a potem odrzuć nową prośbę. Następnie {cashier} poprosi przy kasie, a Ty możesz zatwierdzić tamtą prośbę.',
    'till.session.secondNowAlone':
      'Jeśli nie ma innego zatwierdzającego, a {cashier} nie może się zalogować, na razie nie proś ponownie. {rest}',
    'till.session.wayLast':
      'Jeśli to niemożliwe, właściciel może dodać zatwierdzającego na stronie „Loginy” albo wyłączyć ten wymóg w Ustawieniach.',
    'till.session.wayNone':
      'Jeśli nikogo takiego nie ma, właściciel może go dodać na stronie „Loginy” albo wyłączyć ten wymóg w Ustawieniach.',
    'till.session.rejectedBy':
      'Tę prośbę odrzucił(a) {name}. Zanim ponownie poprosisz o zatwierdzenie, zapytaj tę osobę o powód. Nowa prośba obejmie szkice tej zmiany w obecnej postaci.',
    'till.session.needsNew':
      'Pakietu tej zmiany nie można zaksięgować w obecnej postaci, więc ktoś musi ponownie poprosić o zatwierdzenie.',
    'till.session.againHelp':
      'Pakiet tej zmiany nie może zostać zaksięgowany w obecnej postaci (zmienił się, został odrzucony albo zatwierdzony wcześniejszym kluczem zatwierdzającego). Poproś ponownie: nowy pakiet bierze szkice zmiany w obecnej postaci, a stary zostaje odłożony.',
    // #21 r33: the till routes (master b4224dc3).
    // r44: the core's default payment methods and unit, in words.
    'till.method.Cash': 'Gotówka',
    'till.method.Bank': 'Bank',
    'till.method.Transfer': 'Przelew',
    'till.method.Card': 'Karta',
    'till.unit.Unit': 'szt.',
    'till.mainTill': 'Kasa główna',
    'till.doneReturn': 'Zapisano zwrot {invoice}. Zwrócono: {refund}.',
    'till.doneReturnCredited':
      '{amount} pomniejszyło to, co sprzedaż była jeszcze winna, więc tej części nie zwrócono.',
    'till.print.save': 'Zapisz PDF potwierdzenia',
    'till.print.failed':
      'Nie udało się wydrukować potwierdzenia ({message}). Sprzedaż jest zapisana: zapisz PDF i wydrukuj go stamtąd.',
    'till.print.noLink':
      'Odpowiedź sprzedaży nie zawiera łącza do potwierdzenia.',
    'till.receipt.sessionOnly': 'zmiana {session}',
    'till.receipt.coupon': 'Kupon {code}',
    'till.close.warnings': 'Sprawdź przed zamknięciem:',
    // Issue 120 SG6b-1: a GST-registered Singapore company’s till receipt, and
    // the till close’s items sold with no GST code (IRAS’s terms stay
    // English).
    'till.receipt.gstRegNo': 'GST Reg. No.: {number}',
    'till.receipt.uen': 'UEN: {uen}',
    'till.receipt.priceIncludesGst': 'Price Payable includes GST',
    'till.receipt.gstAlone': 'GST {rate}%',
    'till.receipt.gstWithBase': 'GST {rate}% od {base}',
    'till.receipt.markRated': '{rate}% {code}',
    'till.receipt.markExempt': 'Zwolnione {code}',
    'till.receipt.markOutOfScope': 'Poza zakresem {code}',
    'till.receipt.markCustomerAccounting': 'Rozliczenie przez nabywcę {code}',
    'till.receipt.markNone': 'bez kodu GST',
    'till.close.sgUncoded.title':
      'Sprzedane w tej zmianie bez kodu GST (liczba sprzedaży):',
    'till.close.sgUncoded.item': '{item}: {count}',
    'till.close.sgUncoded.wayOut':
      'Potwierdzenia tych sprzedaży nie podają, że cena zawiera GST, a GST F5 pomija te sprzedaże w polach 1–5. Poproś agenta o nadanie każdej pozycji kodu GST; kolejne sprzedaże go użyją.',
    'till.close.sgCustomerAccounting.title':
      'Sprzedane w tej zmianie z rozliczeniem przez nabywcę, SRCA-S (liczba sprzedaży):',
    'till.close.sgCustomerAccounting.wayOutOption':
      'Rozliczenie przez nabywcę wymaga klienta zarejestrowanego jako podatnik GST i sprzedaży powyżej 10 000 SGD (chyba że obejmujesz nim tego klienta bez względu na wartość w ramach opcji IRAS, na podstawie pisemnej umowy, którą strony wspólnie zgłosiły Comptrollerowi GST w IRAS, i przy spełnieniu corocznych warunków), więc sprzedaż w kasie z kodem SRCA-S to prawie zawsze błąd w kodzie: nie naliczono GST. Poproś agenta o sprawdzenie kodu GST każdej pozycji, a księgowego o te sprzedaże.',
    'till.close.nothing':
      'W tej zmianie nic nie sprzedano: zamknięcie nie wymaga zatwierdzenia i niczego nie księguje.',
    'till.close.nothingCounted': 'Policzono: {amount}.',
    'till.close.sendEmpty': 'Zamknij zmianę',
    'till.close.confirmBodyEmpty':
      'Zmiana kończy się teraz: sprzedaż po tym trafi do następnej zmiany. Nic nie sprzedano, a gotówka się zgadza, więc nie ma czego zatwierdzać ani księgować; liczenie zostaje zapisane.',
    'till.close.closedEmpty':
      'Zmiana {session} jest zamknięta. Nic nie sprzedano, a policzona gotówka ({amount}) się zgadza, więc nie ma czego zatwierdzać ani księgować.',
    'till.close.toSession': 'Zmiana',
    'till.session.closedLeft':
      'Zamknięta: nie zostało nic do zatwierdzenia ani zaksięgowania, a policzona gotówka ({amount}) się zgadzała.',
    'till.session.nothingLeft':
      'Nie zostało nic do zatwierdzenia ani zaksięgowania, a policzona gotówka się zgadza. Możesz teraz zakończyć zmianę.',
    'till.session.finish': 'Zakończ zmianę',
    'till.session.closedEmpty':
      'Zamknięta bez niczego do zatwierdzenia ani księgowania: nic nie sprzedano, a policzona gotówka ({amount}) się zgadzała.',
    'till.status.closed': 'Zamknięta (nic do księgowania)',
    'till.refusal.detail': 'Pacioli: {message}',
    'till.refusal.ACCOUNT_DISABLED':
      'Dokument tej zmiany lub wypłata gotówki księguje na wyłączone konto. Nic nie zapisano: zamknij ponownie z innym kontem albo poproś o włączenie konta.',
    'till.refusal.BATCH_APPROVED':
      'Partia tej zmiany jest zatwierdzona: zaksięguje się w obecnej postaci i w zmianie nie można już niczego zmienić.',
    'till.refusal.CASH_TENDERED_NOT_CASH':
      'Gotówka przekazana przez klienta dotyczy płatności gotówką, a ta sprzedaż jej nie ma. Przyjmij gotówkę albo pomiń przekazaną kwotę.',
    'till.refusal.CASH_TENDERED_SHORT':
      'Przekazana gotówka jest mniejsza niż część sprzedaży płacona gotówką. Przelicz ją ponownie.',
    'till.refusal.CASH_OUT_RECORDED':
      'Przy liczeniu tej zmiany wyjęto gotówkę. Poproś ponownie z tą wypłatą.',
    'till.refusal.COUNT_RECORDED':
      'Ta zmiana została już policzona, z innym wynikiem. Zapisane liczenie obowiązuje: poproś ponownie z nim.',
    'till.refusal.DIFFERENCE_CHANGED':
      'Różnica zmieniła się od sprawdzenia (w międzyczasie zapisano sprzedaż lub zwrot). Sprawdź liczenie ponownie i zamknij.',
    'till.refusal.DRAFT_TOTAL_CHANGED':
      'Suma szkicu z tej zmiany zmieniła się od zapisania i zapłaty, więc płatność już się z nią nie zgadza. Anuluj ten szkic i zapisz go ponownie, a potem zamknij zmianę. Nic nie zaksięgowano.',
    'till.refusal.draftTotalChangedPoints':
      'Zapłacono za nią punktami lojalnościowymi, które teraz mogą być warte inną kwotę: zapisz ją z punktami lub płatnością, jakich wymaga dzisiaj. Albo, jeśli zmieniono wartość punktu, przywróć poprzednią, a zmiana zaksięguje się bez zmian.',
    'till.refusal.draftTotalChangedRefund':
      'Zwrot {document} zapisano na {saved}, ale teraz wychodzi {now}, więc wypłacone {paid} się nie zgadza. Anuluj szkic zwrotu i zapisz go ponownie, a potem zamknij zmianę. Nic nie zaksięgowano.',
    'till.refusal.draftTotalChangedRefundCounted':
      'Zwrot {document} zapisano na {saved}, ale teraz wychodzi {now}, więc wypłacone {paid} się nie zgadza. Ta zmiana jest już przeliczona: odrzuć jej paczkę, odrzuć zwrot, zamknij zmianę ponownie i zapisz zwrot na następnej zmianie. Nic nie zaksięgowano.',
    'till.refusal.draftTotalChangedSale':
      'Sprzedaż {document} zapisano na {saved}, ale teraz wychodzi {now}, więc zapłacone {paid} się nie zgadza. Anuluj szkic sprzedaży i zapisz go ponownie, a potem zamknij zmianę. Nic nie zaksięgowano.',
    'till.refusal.draftTotalChangedSaleCounted':
      'Sprzedaż {document} zapisano na {saved}, ale teraz wychodzi {now}, więc zapłacone {paid} się nie zgadza. Ta zmiana jest już przeliczona: odrzuć jej paczkę, odrzuć sprzedaż, zamknij zmianę ponownie i zapisz sprzedaż na następnej zmianie. Nic nie zaksięgowano.',
    'till.refusal.HUMAN_ONLY':
      'O partii zmiany kasowej decyduje człowiek, nigdy Delegate.',
    'till.refusal.IDEMPOTENCY_CONFLICT':
      'Klucz tego żądania był już użyty do innego żądania. Nic nie zapisano: wyślij je ponownie.',
    'till.refusal.IDEMPOTENCY_IN_PROGRESS':
      'To samo żądanie jest jeszcze zapisywane. Poczekaj chwilę i spróbuj ponownie.',
    'till.refusal.OVER_SHORT_MISMATCH':
      'Nadwyżka lub niedobór w zapisie zamknięcia nie zgadza się z różnicą liczenia. Zamknij ponownie, aby sporządzić go od nowa.',
    'till.refusal.PAYMENT_MISMATCH':
      'Płatności nie sumują się do kwoty do zapłaty. Nic nie zapisano.',
    'till.refusal.PAYMENT_REFUSED':
      'Płatność tej zmiany zatrzymałaby jej partię przy księgowaniu (zmieniono ją poza kasą). Popraw lub odrzuć tę sprzedaż i zamknij ponownie.',
    'till.refusal.PRICE_CHANGED':
      'Kwota zmieniła się od chwili pokazania jej klientowi. Nic nie zapisano: pokaż klientowi nową kwotę.',
    'till.refusal.RETURN_EXCEEDS_SOLD':
      'Żądany zwrot przekracza to, co z tej sprzedaży można jeszcze zwrócić. Nic nie zapisano.',
    'till.refusal.RETURN_OVER_SALE':
      'Na razie nic nie wypłacaj: nic nie zapisano. Tego towaru nie można zwrócić osobno, bo oddano by więcej, niż zostało ze sprzedaży. Zwróć wszystko, co z niej zostało, jednym zwrotem.',
    'till.refusal.returnOverEarlier':
      'Na razie nic nie wypłacaj: nic nie zapisano. Zwróć wszystko, co zostało z {sale}, jednym zwrotem: odda on {most}, czyli tyle, ile zostało ze sprzedaży. {earlier}, wcześniejszy zwrot, oddał {gave} za towar, za który zapłacono {paid}.',
    'till.refusal.returnOverAll':
      'Na razie nic nie wypłacaj i poproś właściciela: nic nie zapisano. To wszystko, co zostało z {sale}, ale zwrot oddałby więcej niż {most}, które ze sprzedaży zostało. Nie można go zrobić przy kasie.',
    'till.refusal.returnOverAllOwner':
      'Na razie nic nie wypłacaj: nic nie zapisano. To wszystko, co zostało z {sale}, ale zwrot oddałby więcej niż {most}, które ze sprzedaży zostało. Nie można go zrobić przy kasie: zapytaj księgowego, jak to zaksięgować.',
    'till.refusal.returnOverNone':
      'Nic nie wypłacaj: nic nie zapisano. Wcześniejsze zwroty do {sale} oddały już całą jej cenę, więc za to, co z niej zostało, nic się nie należy.',
    'till.refusal.RETURN_REDEEMED_POINTS':
      'Tej sprzedaży nie można jeszcze zwrócić w Pacioli, bo zapłacono za nią punktami lojalnościowymi. Nic nie zapisano: nie wypłacaj pieniędzy i zapytaj właściciela.',
    'till.refusal.returnRedeemedPointsOwner':
      'Tej sprzedaży nie można jeszcze zwrócić w Pacioli, bo zapłacono za nią punktami lojalnościowymi. Nic nie zapisano: nie wypłacaj pieniędzy.',
    'till.refusal.SESSION_HOLDS_TAX_SALE':
      'Sesja zawiera sprzedaż z podatkiem dla zakupów, której nie można zaksięgować. Strona sesji mówi, którą i co zrobić.',
    'till.refusal.SESSION_HOLDS_POINTS_RETURN':
      'Ta zmiana zawiera zwrot do sprzedaży opłaconej punktami lojalnościowymi, którego Pacioli nie może jeszcze zaksięgować. Otwórz stronę zmiany, aby zobaczyć, co zrobić. Nic nie zaksięgowano.',
    'till.refusal.RETURN_SOURCE_NOT_POSTED':
      'Ta sprzedaż nie jest jeszcze zaksięgowana, więc nie można jej zwrócić. Sprzedaż tej zmiany się odrzuca.',
    'till.refusal.SESSION_DOCUMENTS':
      'Niektórych dokumentów tej zmiany nie można włączyć do partii w obecnej postaci. Sprawdź sprzedaże zmiany.',
    'till.refusal.SUPERSEDED':
      'Tę partię zastąpiło nowsze żądanie: zdecyduj o tamtym.',
    'till.refusal.SESSION_NOT_OPEN':
      'Stan końcowy tej zmiany jest zapisany: nic więcej nie może do niej dołączyć.',
    'till.refusal.CASH_ACCOUNT_IS_GROUP':
      'Konto gotówki kasy (ustawienia sprzedaży w punkcie) jest kontem zbiorczym: najpierw wskaż jedno z jego kont.',
    'till.refusal.CASHIER_REQUIRED':
      'Zmiana kasowa wymaga imienia kasjera: zaloguj się swoim imieniem.',
    'till.refusal.CASH_ACCOUNT_MISSING':
      'Nie ustawiono konta gotówki kasy, a firma nie ma konta gotówki: najpierw ustaw je w ustawieniach sprzedaży w punkcie.',
    'till.refusal.INVALID_CASH_OUT':
      'Gotówkę można wypłacić tylko na konto (nie zbiorcze) inne niż konto gotówki kasy.',
    'till.refusal.INVALID_COUNT':
      'Każda liczba musi być liczbą całkowitą, 0 lub więcej.',
    'till.refusal.IN_APPROVAL':
      'Ta sprzedaż jest we wniosku o zatwierdzenie, więc nie można jej teraz odrzucić.',
    'till.refusal.NOT_IN_SESSION': 'Ta faktura nie jest sprzedażą tej zmiany.',
    'till.refusal.OVER_SHORT_ACCOUNT_MISSING':
      'Stan ma nadwyżkę lub niedobór, a ustawienia sprzedaży w punkcie nie mają na to konta: ustaw konta nadwyżki i niedoboru przed zamknięciem.',
    'till.refusal.PAYMENT_SHARED':
      'Płatność tej sprzedaży opłaca też inne faktury, więc nie można jej odrzucić osobno.',
    'till.refusal.SALE_POSTED':
      'Ta sprzedaż jest zaksięgowana: zamiast ją odrzucać, przyjmij zwrot.',
    'till.refusal.TILL_NOT_FOUND': 'Taka kasa nie istnieje.',
    'till.refusal.TILL_CUSTOMER_ACCOUNTING':
      'Towary objęte rozliczeniem przez nabywcę (SRCA-S) wymagają faktury (Tax Invoice) z numerem rejestracyjnym GST klienta, a potwierdzenie z kasy nią nie jest. Nic nie zapisano: sprzedaj je na fakturze sprzedaży albo, przy zwrocie, wystaw fakturę korygującą do faktury pierwotnej.',
    'till.refusal.customerAccountingItems':
      'Objęte rozliczeniem przez nabywcę (SRCA-S): {items}. Takie towary wymagają faktury (Tax Invoice) z numerem rejestracyjnym GST klienta, a potwierdzenie z kasy nią nie jest. Nic nie zapisano: sprzedaj je na fakturze sprzedaży albo, przy zwrocie, wystaw fakturę korygującą do faktury pierwotnej.',
    'till.refusal.TILL_ITEM_TAX_SIDE':
      'Nie można jeszcze sprzedać: {items}. Ustawiony tam podatek jest dla zakupów. Nic nie zapisano. Resztę możesz sprzedać bez tej pozycji. Poproś właściciela o poprawienie podatku pozycji.',
    'till.refusal.itemTaxSideOwner':
      'Nie można jeszcze sprzedać: {items}. Ustawiony tam podatek jest dla zakupów. Nic nie zapisano. Poproś agenta o poprawienie podatku pozycji (update_item): {fixes}. Resztę można sprzedać bez tej pozycji.',
    'till.refusal.itemTaxSideFix': '{item}: {takes} zamiast {tax}',
    'till.refusal.itemTaxSideFixNone':
      '{item}: szablon sprzedażowy zamiast {tax}',
    'till.refusal.itemQuoted': '„{item}”',
    'till.refusal.CUSTOMER_REQUIRED':
      'Wybierz klienta. Jeśli ta kasa ma mieć klienta domyślnego, poproś właściciela o jego ustawienie.',
    'till.refusal.CUSTOMER_REQUIRED_OWNER':
      'Wybierz klienta. Twój agent może ustawić klienta domyślnego tej kasy (set_till_settings).',
    'till.refusal.CUSTOMER_UNKNOWN':
      'Nie ma klienta o nazwie „{name}”. Sprawdź nazwę albo poproś właściciela o dodanie klienta.',
    'till.refusal.CUSTOMER_UNKNOWN_OWNER':
      'Nie ma klienta o nazwie „{name}”. Sprawdź nazwę; Twój agent dodaje klienta przez create_party.',
    'till.refusal.CUSTOMER_NO_RECEIVABLE':
      'Klient „{name}” nie ma jeszcze konta należności, więc kasa nie może mu sprzedawać. Poproś właściciela o jego ustawienie albo wybierz innego klienta.',
    'till.refusal.CUSTOMER_NO_RECEIVABLE_OWNER':
      'Klient „{name}” nie ma konta należności, więc kasa nie może mu sprzedawać. Twój agent ustawia je przez update_party_account; albo wybierz innego klienta.',
    'till.refusal.SESSION_LOCKED':
      'Stan tej zmiany został policzony do zamknięcia: jej sprzedaży nie można teraz odrzucać.',
    'till.refusal.SESSION_NOT_COUNTED':
      'Zmiana jest wciąż otwarta: najpierw policz gotówkę do zamknięcia.',
    'till.refusal.SESSION_NOT_FOUND': 'Taka zmiana kasowa nie istnieje.',
    'till.refusal.SESSION_POSTED':
      'Ta zmiana jest zaksięgowana: jej zapis zamknięcia jest w księgach.',
    'batch.superseded':
      'Nowszy wniosek zastąpił ten pakiet, więc nie można go już rozstrzygnąć. Rozstrzygnij nowszy:',
    // #43: budgets against actuals (read-only; lib/budgets.ts).
    'nav.budgets': 'Budżety',
    'budgets.title': 'Budżety',
    'budgets.intro':
      'Każdy budżet w zestawieniu z księgami, według kont i miesięcy. Projekty budżetów przygotowuje agent (set_budget); oficjalnym czyni je osoba w Zatwierdzeniach. Ta strona je pokazuje i niczego nie zmienia.',
    'budgets.none': 'Nie ma jeszcze budżetu. Agent ustala go przez set_budget.',
    'budgets.listTitle': 'Budżety według roku obrotowego',
    'budgets.year': 'Rok obrotowy {range}',
    'budgets.accounts.one': '{count} konto',
    'budgets.accounts.few': '{count} konta',
    'budgets.accounts.many': '{count} kont',
    'budgets.accounts.other': '{count} konta',
    'budgets.lines.one': '{count} kwota miesięczna',
    'budgets.lines.few': '{count} kwoty miesięczne',
    'budgets.lines.many': '{count} kwot miesięcznych',
    'budgets.lines.other': '{count} kwoty miesięcznej',
    'budgets.fromMonth': 'Od miesiąca',
    'budgets.toMonth': 'Do miesiąca',
    'budgets.figure': 'W każdym miesiącu',
    'budgets.figure.variance': 'Odchylenie',
    'budgets.figure.actual': 'Wykonanie',
    'budgets.figure.budget': 'Budżet',
    'budgets.runningLabel': 'Miesiące',
    'budgets.eachMonth': 'Każdy miesiąc osobno',
    'budgets.ytd': 'Od początku roku',
    'budgets.help':
      'Wykonanie to obroty w księdze w danym miesiącu, w kierunku samego konta (koszty i aktywa: Wn − Ma; przychody, zobowiązania i kapitał: Ma − Wn). Odchylenie = wykonanie − budżet; procent liczony jest od budżetu. Przychody powyżej budżetu i koszty poniżej budżetu są korzystne; przychody poniżej budżetu i koszty ponad budżet są niekorzystne. Grupa to suma jej kont. Zapisy zamknięcia roku są pominięte w przychodach i kosztach, jak w rachunku zysków i strat. Od początku roku liczy się od pierwszego miesiąca budżetu.',
    'budgets.balanceSheetNote':
      'Dla kont bilansowych (aktywa, zobowiązania, kapitał) wykonanie to obroty netto w okresie, nie saldo. Nie są oznaczane jako korzystne ani niekorzystne: obroty na tych kontach same w sobie nie są ani dobre, ani złe.',
    'budgets.subtree': 'Tylko {account} i konta pod nim.',
    'budgets.allAccounts': 'Pokaż wszystkie konta',
    'budgets.noRows':
      'Na tych kontach w tych miesiącach nie ma budżetu ani zapisów.',
    'budgets.narrow':
      'Na wąskim ekranie każde konto pokazuje sumy za wybrane miesiące. Wybierz najwyżej trzy miesiące, aby zobaczyć je miesiąc po miesiącu.',
    'budgets.account': 'Konto',
    'budgets.monthsEach': '{figure} według miesięcy',
    'budgets.monthsYtd': '{figure} od początku roku według miesięcy',
    'budgets.total': 'Razem {range}',
    'budgets.root.Income': 'Przychody',
    'budgets.root.Expense': 'Koszty',
    'budgets.root.Asset': 'Aktywa',
    'budgets.root.Liability': 'Zobowiązania',
    'budgets.root.Equity': 'Kapitał',
    'budgets.ownRow': '(zaksięgowane na samej grupie)',
    'budgets.notBudgeted': 'bez budżetu',
    'budgets.disabled': 'Wyłączone',
    'budgets.onlyThis': 'Tylko ta grupa',
    'budgets.over': 'ponad budżet',
    'budgets.under': 'poniżej budżetu',
    'budgets.above': 'powyżej budżetu',
    'budgets.below': 'poniżej budżetu',
    'budgets.favourable': 'korzystne',
    'budgets.unfavourable': 'niekorzystne',
    'budgets.draft': 'Szkic',
    'budgets.setBefore': 'Ustalony przed zatwierdzaniem budżetów',
    'budgets.officialSince': 'Oficjalny od {date} · zatwierdzony przez {name}',
    'budgets.revisionLabel': 'Rewizja',
    'budgets.requestPending': 'Czeka na zatwierdzenie',
    'budgets.requestRejected': 'Odrzucona: {reason}',
    'budgets.requestNone': 'Jeszcze nie wysłana do zatwierdzenia',
    'budgets.requestLapsed': 'Prośba wygasła',
    'budgets.baseGone': 'Rewiduje {name}, który nie jest już oficjalny',
    'budgets.replaced': 'Zastąpił {name} {date}',
    'budgets.seeFigures': 'Zobacz liczby',
    'budgets.shownOfficial': 'Pokazany: {name}, oficjalny budżet od {date}, zatwierdzony przez {by}.',
    'budgets.shownSetBefore': 'Pokazany: {name}, ustalony przed zatwierdzaniem budżetów.',
    'budgets.shownDraft': 'Pokazany: {name}, szkic, jeszcze nieoficjalny.',
    'budgets.shownDraftRevises': 'Pokazany: {name}, szkic rewizji {base}, jeszcze nieoficjalny.',
    'budgets.shownSuperseded': 'Pokazany: {name}, zastąpiony przez {by} {date}.',
    'budgets.accountsChange.one': '{count} konto się zmienia',
    'budgets.accountsChange.few': '{count} konta się zmieniają',
    'budgets.accountsChange.many': '{count} kont się zmienia',
    'budgets.accountsChange.other': '{count} konta się zmienia',
    'budgetApproval.badge': 'ZATWIERDZENIE BUDŻETU',
    'budgetApproval.year': 'Rok obrotowy {range}',
    'budgetApproval.revises': 'Rewiduje {name}: oficjalny od {date}, zatwierdzony przez {by}',
    'budgetApproval.revisesSetBefore': 'Rewiduje {name}: ustalony przed zatwierdzaniem budżetów',
    'budgetApproval.revisesWas':
      'Rewiduje {name}: oficjalny od {date} do {until}, zatwierdzony przez {by}',
    'budgetApproval.revisesSetBeforeReplaced':
      'Rewiduje {name}: ustalony przed zatwierdzaniem budżetów, zastąpiony {until}',
    'budgetApproval.consequenceRevision': 'Po zatwierdzeniu ta rewizja staje się oficjalnym budżetem na {year}; {base} zostaje zachowany jako zastąpiony. Niczego nie księguje.',
    'budgetApproval.consequenceNew': 'Po zatwierdzeniu ten budżet staje się oficjalnym budżetem na {year}. Niczego nie księguje.',
    'budgetApproval.beside.one':
      '{year} ma już {count} oficjalny budżet: {names}. Ten byłby oficjalny obok niego, a nie zamiast niego.',
    'budgetApproval.beside.few':
      '{year} ma już {count} oficjalne budżety: {names}. Ten byłby oficjalny obok nich, a nie zamiast nich.',
    'budgetApproval.beside.many':
      '{year} ma już {count} oficjalnych budżetów: {names}. Ten byłby oficjalny obok nich, a nie zamiast nich.',
    'budgetApproval.beside.other':
      '{year} ma już {count} oficjalnego budżetu: {names}. Ten byłby oficjalny obok nich, a nie zamiast nich.',
    'budgetApproval.seeRevision': 'Zobacz tę rewizję wobec wykonania',
    'budgetApproval.seeBudget': 'Zobacz ten budżet wobec wykonania',
    'budgetApproval.changesTitle': 'Co się zmienia, według kont (cały rok)',
    'budgetApproval.linesTitle': 'Według kont (cały rok)',
    'budgetApproval.colAccount': 'Konto',
    'budgetApproval.colOfficial': 'Oficjalny',
    'budgetApproval.colRevision': 'Rewizja',
    'budgetApproval.colDifference': 'Różnica',
    'budgetApproval.colYear': 'Cały rok',
    'budgetApproval.colMonth': 'Miesiąc',
    'budgetApproval.moved': 'przesunięte miesiące',
    'budgetApproval.dropped': 'usunięte',
    'budgetApproval.added': 'nowe',
    'budgetApproval.monthsShow': 'Miesiące, które się zmieniają',
    'budgetApproval.unchanged.one': '{count} konto bez zmian',
    'budgetApproval.unchanged.few': '{count} konta bez zmian',
    'budgetApproval.unchanged.many': '{count} kont bez zmian',
    'budgetApproval.unchanged.other': '{count} konta bez zmian',
    'budgetApproval.totals': 'Przychody {income} · koszty {expense} · wynik {net}',
    'budgetApproval.baseGone': 'Rewiduje {base}, który nie jest już oficjalny: w jego miejsce zatwierdzono {by}. Nie można jej zatwierdzić; odrzuć ją, a agent może usunąć szkic.',
    'budgetApproval.personOnly': 'Budżet zatwierdza osoba.',
    'budgetApproval.confirmRevision': '{name} stanie się oficjalnym budżetem na {year}. {base} zostaje zachowany jako zastąpiony. {changes}.',
    'budgetApproval.confirmNew': '{name} stanie się oficjalnym budżetem na {year}. {changes}.',
    'budgets.on': 'zgodnie z budżetem',
    'budgets.historyTitle': 'Zmiany budżetu {budget}',
    'budgets.noHistory': 'Nie zapisano żadnej zmiany.',
    'budgets.added': 'Utworzono',
    'budgets.changed': 'Zmieniono',
    'budgets.by': 'przez {agent}',
    'budgets.why': 'Powód: {reason}',
    'budgets.changedDates': 'Rok zmieniono z {before} na {after}.',
    'budgets.changedDescription': 'Zmieniono opis.',
    'budgets.lineAdded': 'dodano, {after} na rok',
    'budgets.lineRemoved': 'usunięto (było {before} na rok)',
    'budgets.lineChanged': '{before} → {after} na rok',
    'budgets.monthsChanged.one': '({count} miesiąc zmieniony)',
    'budgets.monthsChanged.few': '({count} miesiące zmienione)',
    'budgets.monthsChanged.many': '({count} miesięcy zmienionych)',
    'budgets.monthsChanged.other': '({count} miesiąca zmienionego)',
    'budgets.more.one': '{count} konto więcej',
    'budgets.more.few': '{count} konta więcej',
    'budgets.more.many': '{count} kont więcej',
    'budgets.more.other': '{count} konta więcej',
    // #93: projects compared (lib/projectComparison.ts).
    'nav.projectComparison': 'Porównanie projektów',
    'budgets.toProjects': 'Porównaj projekty (wydarzenia) w kolejnych latach',
    'budgets.onlyYear':
      'Tylko pozycje i zapisy projektu {project} w roku tego budżetu. Całe wydarzenie, łącznie z zaliczkami zapłaconymi rok wcześniej:',
    'budgets.compareProject': 'Porównaj {project} w kolejnych latach',
    'projects.title': 'Porównanie projektów',
    'projects.intro':
      'Projekty obok siebie, np. to samo wydarzenie rok po roku: dla każdego konta budżet, wykonanie i wykonanie jako procent budżetu każdego projektu oraz zmiana względem poprzedniego projektu. Budżety ustala agent; ta strona je pokazuje i niczego nie zmienia.',
    'projects.toBudgets': 'Wróć do budżetów',
    'projects.chosen': 'Projekty do porównania, w kolejności',
    'projects.pick':
      'Wybierz projekty do porównania, od najstarszego. Każdy porównywany jest z poprzednim.',
    'projects.earlier': 'Przesuń {project} wcześniej',
    'projects.later': 'Przesuń {project} później',
    'projects.remove': 'Usuń {project}',
    'projects.add': 'Dodaj projekt',
    'projects.addChoose': 'Wybierz projekt…',
    'projects.none': 'Nie ma jeszcze projektów. Projekty zakłada się w sekcji',
    'projects.noneLink': 'Miejsca powstawania kosztów i projekty',
    'projects.help':
      'Dane projektu obejmują cały projekt, niezależnie od dat: każdy zaksięgowany zapis z tym projektem i każdą pozycję budżetu, która go wskazuje, w dowolnym roku obrotowym. Koszty zapłacone w roku przed wydarzeniem liczą się więc do tego wydarzenia.',
    'projects.conflict':
      '{project} ma pozycje w budżetach {budgets}, oba na rok {year}, więc jego budżet liczyłby się dwa razy. Wybierz poniżej jeden budżet na każdy rok; pozostałe budżety liczą się zawsze.',
    'projects.overlap.two': '{project} ma dwa budżety na rok {year}:',
    'projects.overlap.many': '{project} ma {count} budżety na rok {year}:',
    'projects.countThese': 'Uwzględnij te budżety',
    'projects.counted':
      'Uwzględnione budżety tam, gdzie się nakładają: {budgets}.',
    'projects.chooseAgain': 'Wybierz ponownie',
    'projects.noRows':
      'Dla tych projektów nic nie zaplanowano ani nie zaksięgowano.',
    'projects.frame': 'Porównanie projektów według kont',
    'projects.percent': '% budżetu',
    'projects.change': 'Zmiana względem {previous}',
    'projects.changePercent': 'Zmiana %',
    'projects.changeFrom': 'Zmiana względem',
    'projects.figuresLine': 'Budżet {budget} · Wykonanie {actual} · {percent}',
    'projects.figuresNoBudget': 'Brak budżetu · Wykonanie {actual}',
    'projects.changeLine': 'Zmiana względem {previous}: {amount} ({percent})',
    'projects.changeLineAmount': 'Zmiana względem {previous}: {amount}',
    'projects.section.income': 'Przychody',
    'projects.section.expense': 'Koszty',
    'projects.total.income': 'Przychody razem',
    'projects.total.expense': 'Koszty razem',
    'projects.net': 'Wynik (przychody − koszty)',
    'projects.noBudget': 'brak budżetu',
    'projects.budgetsTitle': 'Budżety zsumowane dla każdego projektu',
    'projects.budgetsSummed': 'Zsumowane budżety',
    'projects.budgetsOf': '{project}: {budgets}',
    'projects.budgetsNone': '{project}: brak budżetu',
    'projects.whole':
      'Wykonanie liczone jest w kierunku konta: przychody to pieniądze zarobione (Ma − Wn), koszty to pieniądze wydane (Wn − Ma). Zapisy zamknięcia roku są pominięte. Sumy obejmują konta bez budżetu: budżet sumy obejmuje konta, które mają budżet, a wykonanie wszystkie konta, więc koszt bez budżetu podnosi procent sumy. Budżet wyniku liczy sekcję bez budżetu jako 0. Procenty zaokrąglone do jednego miejsca po przecinku; „—” oznacza brak podstawy do dzielenia.',
    // r45: an account disabled after the approval (postsToDisabled).
    'disabled.title': 'Księgowanie się zatrzyma: konto jest wyłączone',
    'disabled.item': '{document} księguje na {accounts}, obecnie wyłączone.',
    'disabled.titlePending': 'Nie można zatwierdzić: konto jest wyłączone',
    'disabled.whatSingle':
      'Nic z tego, co zatwierdzono, się nie zmieniło, więc zatwierdzenie nadal obowiązuje. Poproś agenta o ponowne włączenie konta, a potem zaksięguj. Albo poproś go o odrzucenie wersji roboczej: zatwierdzenie wtedy wygasa.',
    'disabled.whatBatch':
      'Nic z tego, co zatwierdzono, się nie zmieniło, więc zatwierdzenie partii nadal obowiązuje. Poproś agenta o ponowne włączenie konta, a potem zaksięguj. Albo poproś go o odrzucenie wersji roboczej: wygasa wtedy cała partia, a jej pozostałe dokumenty wymagają nowego wniosku.',
    'disabled.whatPending':
      'Zatwierdzenie jest odrzucane, dopóki konto jest wyłączone. Poproś agenta o ponowne włączenie konta albo o zmianę wersji roboczej.',
    'cantPost.title':
      'Księgowanie się zatrzyma: towaru lub jego wartości już nie ma',
    'cantPost.titlePending':
      'Nie można teraz zatwierdzić: księgowanie zostałoby odrzucone',
    'cantPost.pendingSingle':
      'Możesz to odrzucić. Albo zostaw do decyzji: jeśli przyczyna zniknie (na przykład sprzedaż tego towaru zostanie anulowana), dokument będzie można zatwierdzić bez zmian.',
    'cantPost.pendingBatch':
      'Możesz odrzucić pakiet; agent może wtedy ponownie poprosić o zatwierdzenie pozostałych dokumentów. Albo zostaw do decyzji: jeśli przyczyna zniknie (na przykład sprzedaż tego towaru zostanie anulowana), pakiet będzie można zatwierdzić bez zmian.',
    'cantPost.approvedSingle':
      'Zatwierdzenie nadal obowiązuje: jeśli przyczyna zniknie (na przykład sprzedaż tego towaru zostanie anulowana), dokument będzie można zaksięgować. Jeśli nie, poproś agenta o zaksięgowanie, a potem o odrzucenie wersji roboczej: gdy księgowanie zostanie odrzucone, wersję roboczą można odrzucić, a zatwierdzenie wygasa.',
    'cantPost.approvedBatch':
      'Zatwierdzenie pakietu nadal obowiązuje: jeśli przyczyna zniknie (na przykład sprzedaż tego towaru zostanie anulowana), pakiet będzie można zaksięgować. Jeśli nie, poproś agenta o zaksięgowanie pakietu, a potem o odrzucenie wersji roboczej: gdy księgowanie zostanie odrzucone, wersję roboczą można odrzucić. Wygasa wtedy cały pakiet, a jego pozostałe dokumenty wymagają nowego wniosku.',
    'cantPost.pendingTill':
      'Będzie można zatwierdzić, gdy przyczyna zniknie: na przykład anuluj dokument, który pobrał ten towar, i zaksięguj go ponownie po tej sesji. Jeśli odrzucisz pakiet, sesja może poprosić tylko o te same dokumenty.',
    'cantPost.approvedTill':
      'Zatwierdzenie nadal obowiązuje. Gdy przyczyna zniknie (na przykład anuluj dokument, który pobrał ten towar, i zaksięguj go ponownie po tej sesji), zaksięguj pakiet.',
    // Issue 254: an invoice's reasons (agent-tools/invoicePostable.ts).
    'cantPost.titleDiscount':
      'Księgowanie się zatrzyma: nie ma konta rabatów',
    'cantPost.titleAny':
      'Księgowanie się zatrzyma: zostałoby teraz odrzucone',
    'cantPost.discountWhy':
      'zawiera rabat {amount}, a firma nie ma konta rabatów, na które można go zaksięgować.',
    'cantPost.discountSingle':
      'Poproś agenta o ustawienie konta rabatów albo o usunięcie rabatu, a potem o ponowny wniosek o zatwierdzenie.',
    'cantPost.discountBatch':
      'Poproś agenta o ustawienie konta rabatów albo o usunięcie rabatu, a potem o ponowny wniosek o zatwierdzenie całego pakietu.',
    'cantPost.discountTill':
      'Poproś agenta o ustawienie konta rabatów, a potem ponownie poproś o zatwierdzenie tej sesji.',
    'cantPost.rejectSingle':
      'Możesz to też odrzucić.',
    'cantPost.rejectBatch':
      'Możesz też odrzucić pakiet.',
    'cantPost.invoice.pendingSingle':
      'Odrzuć to. Agent może wtedy odrzucić wersję roboczą i sporządzić ją ponownie, jeśli jest jeszcze co zafakturować lub zwrócić.',
    'cantPost.invoice.pendingBatch':
      'Odrzuć pakiet. Agent może wtedy odrzucić tę fakturę lub ten zwrot, sporządzić dokument ponownie, jeśli jest jeszcze co zafakturować lub zwrócić, i ponownie poprosić o zatwierdzenie pozostałych dokumentów.',
    'cantPost.invoice.approvedSingle':
      'Poproś agenta o zaksięgowanie, a potem o odrzucenie wersji roboczej: gdy księgowanie zostanie odrzucone, wersję roboczą można odrzucić, a zatwierdzenie wygasa.',
    'cantPost.invoice.approvedBatch':
      'Poproś agenta o zaksięgowanie pakietu, a potem o odrzucenie wersji roboczej: gdy księgowanie zostanie odrzucone, wersję roboczą można odrzucić. Wygasa wtedy cały pakiet, a jego pozostałe dokumenty wymagają nowego wniosku.',
    'cantPost.openBatch': 'Otwórz pakiet {batch}, aby o nim zdecydować',
    'cantPost.before':
      'Dokumenty, które jeszcze się zaksięgują przed nim: {count}. Księgowanie zatrzyma się na nim; żaden następny się nie zaksięguje.',
    'cantPost.beforeNone':
      'Żaden dokument nie zaksięguje się przed nim: księgowanie zatrzyma się na nim i żaden następny się nie zaksięguje.',
    'block.cantPost': 'księgowanie zostałoby teraz odrzucone',
    'block.budgetBaseGone': 'budżet, który rewiduje, nie jest już oficjalny',
    'block.postsToDisabled': 'dokument księguje na wyłączone konto',
    // r40 (#24): India GST: the register, GSTR-1, GSTR-3B's warnings, refusals.
    'nav.gst': 'Rejestr GST',
    'gst.title': 'Rejestr GST',
    'gst.intro':
      'Zaksięgowane faktury i korekty sprzedaży lub zakupu, po jednym wierszu na kategorię GST, podatek z księgi. Tylko do odczytu: deklaracje składa się w portalu GST.',
    'gst.notIndia': 'Rejestr GST dotyczy firmy w Indiach.',
    'gst.kind': 'Rejestr',
    'gst.kind.sales': 'Sprzedaż',
    'gst.kind.purchase': 'Zakupy',
    'gst.company': 'GSTIN firmy {gstin} · stan {state}',
    'gst.none': 'brak',
    'gst.noRows': 'W tym okresie nic nie zaksięgowano.',
    'gst.issuesTitle': 'Do poprawienia przed deklaracją',
    'gst.col.invoice': 'Faktura',
    'gst.col.party': 'Kontrahent',
    'gst.col.placeOfSupply': 'Miejsce dostawy',
    'gst.col.supply': 'Kategoria',
    'gst.col.taxableValue': 'Wartość opodatkowana',
    'gst.col.cess': 'Cess',
    'gst.col.afterTax': 'Korekta po podatku',
    'gst.col.invoiceValue': 'Wartość faktury',
    'gst.col.rate': 'Stawka',
    'gst.creditNote': 'Korekta do {against}',
    'gst.debitNote': 'Nota obciążeniowa do {against}',
    'gst.unregistered': 'niezarejestrowany',
    'gst.state.inter': 'między stanami',
    'gst.state.intra': 'w obrębie stanu',
    'gst.state.unknown': 'stan nieznany',
    'gst.rate': '{rate}%',
    'gst.supply.nil': 'Stawka zerowa',
    'gst.supply.exempt': 'Zwolnione',
    'gst.supply.nonGst': 'Poza GST',
    'gst.noHsn': 'brak HSN',
    'gst.total': 'Razem ({count})',
    'gst.help':
      'Wartość opodatkowana to wartość, od której naliczono podatek. Korekta po podatku to reszta wartości faktury: wykorzystane punkty lojalnościowe, rabat na fakturze, zaokrąglenie. Wartość opodatkowana + podatek + korekta = wartość faktury. Każdy podatek jest odczytany z księgi.',
    'gst.issue.PLACE_OF_SUPPLY_UNKNOWN':
      'brak miejsca dostawy: kontrahent nie ma stanu (brak adresu i GSTIN).',
    'gst.issue.IGST_ON_INTRA_STATE_SUPPLY':
      'IGST naliczony od dostawy w obrębie jednego stanu: powinny być CGST i SGST.',
    'gst.issue.CGST_ON_INTER_STATE_SUPPLY':
      'CGST i SGST naliczone od dostawy między stanami: powinien być IGST.',
    'gst.issue.MIXED_TAX_HEADS': 'na jednej fakturze IGST i CGST/SGST.',
    'gst.issue.COMPANY_STATE_UNKNOWN':
      'nie znamy stanu firmy: podaj jej GSTIN albo adres.',
    'gst.issue.AFTER_TAX_REDUCTION':
      'obniżka po podatku o rupię lub więcej (punkty lojalnościowe, rabat na fakturze): podatek naliczono od wartości sprzed obniżki.',
    'gst.issue.HSN_MISSING': 'pozycja nie ma kodu HSN ani SAC.',
    'gst.issue.SHIPPING_BILL_MISSING':
      'eksport towarów nie ma dokumentu wywozu (shipping bill): tabela 6A wymaga kodu portu, numeru i daty.',
    'gst.issue.GST_JOURNAL_ENTRIES':
      'Polecenia księgowania na kontach GST w tym okresie: {count} (Wn {debit}, Ma {credit}). GSTR-3B jest odczytywana tylko z zaksięgowanych faktur, więc ich w niej nie ma: przed złożeniem sprawdź, czy któreś powinno się w niej znaleźć.',
    'gst.refusal.PLACE_OF_SUPPLY_LOCKED':
      'Nie można zmienić miejsca dostawy kontrahenta: ma faktury zaksięgowane, zanim adresy zaczęto zapisywać z fakturą, a złożona deklaracja odczytuje adres w obecnej postaci.',
    'gst.refusal.GSTIN_LOCKED':
      'Nie można zmienić GSTIN kontrahenta, który ma zaksięgowane faktury lub korekty: złożona deklaracja przeniosłaby je między B2B a B2C. Dla nowej rejestracji utwórz nowego kontrahenta.',
    'gstr1.intro':
      'Tabele GSTR-1 z rejestru GST za wybrany okres. Plik CSV każdej tabeli ma kolumny portalu.',
    'gstr1.empty': 'W tej tabeli nic nie ma za ten okres.',
    'gstr1.table.b2b': '4A · B2B: dla zarejestrowanych',
    'gstr1.table.b2cl':
      '5 · B2CL: duże dostawy między stanami dla niezarejestrowanych',
    'gstr1.table.b2cs': '7 · B2CS: pozostałe dostawy dla niezarejestrowanych',
    'gstr1.table.exp': '6A · EXP: eksport',
    'field.gstExport': 'Eksport',
    'field.shippingBill': 'Dokument wywozu',
    'gst.export.WPAY': 'z zapłatą IGST (WPAY)',
    'gst.export.WOPAY': 'w ramach gwarancji lub LUT, bez IGST (WOPAY)',
    'gst.shippingBill.value': 'Nr {number}, {date}, port {port}',
    'gst.shippingBill.none':
      'jeszcze nie zapisany: tabela 6A wymaga kodu portu, numeru i daty',
    'gstr1.col.exportType': 'Rodzaj eksportu',
    'gstr1.col.shippingBill': 'Dokument wywozu',
    'gstr1.col.urType': 'Typ UR',
    'gstr1.urType.B2CL': 'B2CL: duża dostawa międzystanowa',
    'gstr1.urType.EXPWP': 'EXPWP: eksport z zapłaconym IGST',
    'gstr1.urType.EXPWOP': 'EXPWOP: eksport bez IGST',
    'gstr1.table.cdnr': '9B · CDNR: korekty i noty dla zarejestrowanych',
    'gstr1.table.cdnur': '9B · CDNUR: korekty i noty dla niezarejestrowanych',
    'gstr1.table.nil': '8 · Stawka zerowa, zwolnione i poza GST',
    'gstr1.table.hsn': '12 · Zestawienie według HSN',
    'gstr1.col.supplies': 'Dostawy',
    'gstr1.col.quantity': 'Ilość',
    'gstr1.nil.inter.registered': 'Między stanami, dla zarejestrowanych',
    'gstr1.nil.inter.unregistered': 'Między stanami, dla niezarejestrowanych',
    'gstr1.nil.intra.registered': 'W obrębie stanu, dla zarejestrowanych',
    'gstr1.nil.intra.unregistered': 'W obrębie stanu, dla niezarejestrowanych',
    'gstr1.notFilledTitle': 'Tabele, których Pacioli nie wypełnia',
    'gstr1.tableNo': 'Tabela {table}',
    'gstr1.notFilled.6B_6C':
      'dostawy do jednostek i deweloperów SEZ oraz eksport domniemany: nie są ewidencjonowane osobno (eksport jest w 6A).',
    'gstr1.notFilled.11':
      'otrzymane i rozliczone zaliczki: GST od zaliczek nie jest ewidencjonowany.',
    'gstr1.notFilled.9A_9C_10':
      'zmiany: zaksięgowaną fakturę zmienia się tylko korektą lub notą, a notę tylko kolejną notą.',
    'gstr1.notFilled.13': 'wystawione dokumenty: jeszcze nie liczone.',
    'gstr1.notFilled.14_15':
      'dostawy przez operatorów e-commerce: nie są ewidencjonowane.',
    'forms.warningsTitle': 'Do sprawdzenia przed złożeniem',
    // Task vn10 (issues 108 and 110): what B03's lines 21 to 36 can't place.
    'forms.cashLines.materials':
      'Materiały z magazynu zużyto na środek trwały. Są w pozycji 21, jakby zapłacono za nie teraz, i poza zmianą stanu zapasów.',
    'forms.cashLines.bondPaid':
      'W okresie, w którym wyemitowano obligacje, wypłacono środki z konta wyemitowanych obligacji (343). Kwota jest w pozycji 34 jako spłata. Jeśli był to koszt emisji, odejmij ją od pozycji 33.',
    'forms.cashLines.stakeFromLoan':
      'Udział w innej spółce opłacono bezpośrednio z pożyczki, więc pieniądze nie przeszły przez konta firmy. Nie ma go w żadnej pozycji. Okólnik nie mówi, czy pożyczka i udział należą do tego formularza: zapytaj księgowego przed złożeniem.',
    'forms.cashLines.stakePaid':
      'Zapłacono sprzedawcy udziału w innej spółce lub otrzymano od niego zwrot, a księgi nie mówią dokładnie, za co. Kwota jest w pozycji 25 (B03-DN) lub 23 (B03-DNN), do wysokości udziału. Powiąż płatność z fakturą albo sprawdź kwotę.',
    'forms.cashLines.soldApart':
      'Udział w innej spółce lub nieruchomość inwestycyjną wyksięgowano zapisem, który nie obejmuje całej zapłaty. To, co otrzymasz za nie osobno, jest w działalności operacyjnej. Należy do pozycji 22 (nieruchomość) albo 26 (B03-DN) lub 24 (B03-DNN) (udział), w okresie otrzymania. Popraw formularz przed złożeniem.',
    'forms.cashLines.saleReceivedApart':
      'Część tego, co nabywca był Ci winien za udział w innej spółce lub nieruchomość inwestycyjną sprzedane z odroczoną płatnością, rozliczono w tym zapisie bez gotówki: otrzymano ją przed sprzedażą (zaliczka) albo skompensowano z innym kontem (kaucja lub to, co jesteś winien nabywcy). Nie ma jej w żadnej pozycji inwestycyjnej. Do kwoty obok może dotyczyć sprzedaży. Jeśli wpłynęła jako gotówka, należy do pozycji 22 (nieruchomość) albo 26 (B03-DN) lub 24 (B03-DNN) (udział), w okresie otrzymania. Popraw formularz przed złożeniem.',
    'forms.cashLines.settledApart': 'do {amount} może dotyczyć sprzedaży',
    'forms.cashLines.saleReceivedUnclear':
      'Nabywca, który jest Ci winien za udział w innej spółce lub nieruchomość inwestycyjną sprzedane z odroczoną płatnością, a także za inne rzeczy, zapłacił, a wpłata nie jest powiązana ze sprzedażą. Jest w działalności operacyjnej. Jeśli była za sprzedaż, należy do pozycji 22 (nieruchomość) albo 26 (B03-DN) lub 24 (B03-DNN) (udział), do kwoty, która pozostaje do zapłaty za sprzedaż (obok). Powiąż wpłatę z zapisem sprzedaży albo popraw formularz przed złożeniem.',
    'forms.cashLines.owedForSale': '{amount} pozostaje do zapłaty za sprzedaż',
    'forms.cashLines.fullForm':
      'Numery pozycji pochodzą z {form}, pełnego formularza.',
    'forms.interest.counted':
      'Odsetki od pożyczek w tym formularzu pochodzą z kont: {list}.',
    'forms.interest.none':
      'Odsetki od pożyczek nie mają w tym formularzu własnej kwoty: plan kont trzyma je razem z innymi kosztami finansowymi, a Pacioli nie zgaduje, co jest czym.',
    'forms.interest.ownerOnly':
      'Konta z odsetkami może wybrać właściciel.',
    'forms.interest.choose':
      'Wybierz konta z odsetkami',
    'forms.interest.change':
      'Zmień konta',
    'forms.interest.help':
      'Zaznacz konta kosztów finansowych (635), na których są odsetki od pożyczek. Konto obejmuje swoje subkonta. Użyją ich rachunek wyników, rachunek przepływów pieniężnych i noty, także za wcześniejsze lata.',
    'forms.interest.capToo':
      'Strona CIT używa tej samej listy do limitu odsetek.',
    'forms.interest.capMoves':
      'Strona CIT używa tej samej listy do limitu odsetek. Firma ma podmiot powiązany, więc zapis tutaj zmieni też ten limit.',
    'forms.interest.noAccount':
      'Plan kont nie ma konta 635, więc nie ma odsetek do pokazania.',
    'forms.interest.single':
      '635 nie ma subkont. Jeśli je zaznaczysz, wszystko na nim liczy się jako odsetki, oprócz różnic kursowych zaksięgowanych przez Pacioli. Aby pokazać same odsetki, poproś agenta o otwarcie osobnego konta, np. 6351, i przeniesienie tam odsetek.',
    'forms.interest.save':
      'Zapisz',
    'forms.interest.saving':
      'Zapisywanie…',
    'forms.interest.cancel':
      'Anuluj',
    'forms.interest.reason':
      'Zapisano na stronie formularzy',
    'forms.cashLines.interestUnclear':
      'Mogły tu zostać zapłacone odsetki, a księgi tego nie mówią: konto, z którego je zapłacono (np. 335), zawiera też inne długi, albo zapłacono je z góry (242). Kwota jest w pozycji tego konta, a nie w pozycji zapłaconych odsetek. Osobne konto tylko na odsetki, np. 3351, da pewność.',
    'forms.cashLines.bondRepo':
      'Zapłacono lub otrzymano pieniądze za obligacje skarbowe sprzedane z obietnicą odkupu (konto 171). Są w pozycjach 16 i 17, bo konto nie mówi, po której stronie transakcji jest firma. Jeśli firma sprzedała obligacje, kwota należy do pozycji 33 i 34. Jeśli je kupiła, należy do pozycji 23 i 24. Twój agent może zapisać, która to strona, a formularz się do tego dostosuje.',
    'forms.cashLines.preferredShares':
      'Zapłacono lub otrzymano pieniądze za akcje uprzywilejowane (konto 41112). Są w pozycjach 31 i 32, jako kapitał własny. Jeśli firma musi te akcje odkupić, są długiem, a kwota należy do pozycji 33 i 34. Twój agent może to zapisać, a formularz się do tego dostosuje.',
    'forms.cashLines.incomeTax':
      'Kwotę inwestycyjną lub finansową rozliczono z podatkiem dochodowym, bez przepływu pieniędzy. Nadal jest w swojej pozycji.',
    'forms.cashLines.assetOtherAccount':
      'Środki trwałe ujęto w korespondencji z kontem, które nie jest kontem dostawcy, np. cłem importowym. Kwota jest w pozycji 21, jakby zapłacono ją teraz.',
    'forms.cashLines.foreignInvoice':
      'Zapłacono fakturę w walucie obcej, na której są środki trwałe. Pozycja 21 ujmuje je po kursie faktury; różnica kursowa jest w działalności operacyjnej.',
    'forms.cashLines.partlyCash':
      'Dług za środki trwałe rozliczono z innym kontem, a nie pieniędzmi. Jest w pozycji 21, jakby go zapłacono.',
    'forms.cashLines.refund':
      'Dostawca, który odebrał środki trwałe, zwrócił pieniądze bez powiązania z fakturą korygującą. Zwrot pomniejsza pozycję 21.',
    'forms.cashLines.unlinkedPayment':
      'Płatność dla dostawcy, który ma niezapłaconą fakturę za środki trwałe, nie jest powiązana z żadną fakturą. Jest w pozycji 21, jakby dotyczyła tych środków. Powiąż ją z fakturą, którą zapłacono.',
    'forms.cashLines.paidInAdvance':
      'Środki trwałe zafakturował dostawca, który dostał wcześniej zaliczkę. Zaliczka jest w pozycji 21 razem z fakturą. Zapłacono ją w poprzednim okresie albo nie jest powiązana z fakturą.',
    'forms.cashLines.openAdvance':
      'Dostawca dostał zaliczkę i nie ma jeszcze faktury. Zaliczka jest w zobowiązaniach. Jeśli dotyczyła robót budowlanych, należy do pozycji 21 w okresie, w którym ją zapłacono: popraw formularz przed złożeniem. Pacioli przeniesie ją tam po zaksięgowaniu faktury wykonawcy. Jeśli dotyczyła czegoś innego, zostaw ją bez zmian.',
    'forms.cashLines.advanceFreed':
      'Z tego zapisu wynika, że wcześniejsza płatność dla dostawcy nie ma jeszcze faktury. Od tego zapisu jest zaliczką, w zobowiązaniach. Jeśli dotyczyła budowy, należy do pozycji 21 w tym okresie: popraw formularz przed złożeniem. Pacioli przeniesie ją tam po zaksięgowaniu faktury wykonawcy. Jeśli dotyczyła czegoś innego, zostaw ją.',
    'forms.cashLines.correctedHere':
      'Pozycja 21 jest tu skorygowana: ten zapis pokazuje, że wcześniejsza płatność, niepowiązana z żadną fakturą, dotyczyła czegoś innego, niż przyjęło Pacioli. Złożony już formularz pozostaje bez zmian.',
    'forms.cashLines.advanceBilledLater':
      'Zaliczka dla wykonawcy budowy jest w pozycji 21 z powodu faktury z datą po tym okresie. Przed zaksięgowaniem faktury była w zobowiązaniach. Złożony już formularz pokazuje dawny podział; sumy są takie same.',
    'forms.cashLines.moved': '{amount} przeniesiono z zobowiązań do pozycji 21 na podstawie faktury',
    'forms.cashLines.assetByJournal':
      'Zapłacono dostawcy, któremu należało się za środki trwałe i za coś innego. Płatność jest w pozycji 21, do wartości środków trwałych.',
    'forms.statement.gstr3b': 'GSTR-3B',
    // #47: sales and purchase orders.
    'nav.orders': 'Zamówienia',
    'docType.SalesOrder': 'Zamówienie sprzedaży',
    'docType.PurchaseOrder': 'Zamówienie zakupu',
    'docType.Budget': 'Budżet',
    'field.order': 'Zamówienie',
    'docPage.fromOrder': 'Utworzona z zamówienia',
    'orders.title': 'Zamówienia',
    'orders.intro':
      'Zamówienia sprzedaży i zakupu oraz postęp każdej pozycji. Zamówienie nigdy nie jest księgowane: faktury, wydania i przyjęcia utworzone z niego zatwierdza się jak każdy inny dokument.',
    'orders.side.label': 'Rodzaj',
    'orders.side.sales': 'Zamówienia sprzedaży',
    'orders.side.purchase': 'Zamówienia zakupu',
    'orders.filter.label': 'Które zamówienia',
    'orders.filter.open': 'Otwarte',
    'orders.filter.toDeliver': 'Do wydania lub przyjęcia',
    'orders.filter.toBill': 'Do zafakturowania',
    'orders.filter.all': 'Wszystkie',
    'orders.empty.open':
      'Brak otwartych zamówień: żadne potwierdzone nie ma nic do wydania ani zafakturowania.',
    'orders.empty.toDeliver': 'Nic do wydania ani przyjęcia.',
    'orders.empty.toBill': 'Nic do zafakturowania.',
    'orders.empty.all': 'Nie ma jeszcze zamówień.',
    'orders.count.one': '{count} zamówienie',
    'orders.count.few': '{count} zamówienia',
    'orders.count.many': '{count} zamówień',
    'orders.count.other': '{count} zamówienia',
    'orders.col.order': 'Zamówienie',
    'orders.col.customer': 'Klient',
    'orders.col.supplier': 'Dostawca',
    'orders.col.expected': 'Termin',
    'orders.col.state': 'Stan',
    'orders.col.total': 'Razem',
    'orders.col.left': 'Pozostało',
    'orders.col.ordered': 'Zamówiono',
    'orders.col.delivered': 'Wydano',
    'orders.col.received': 'Przyjęto',
    'orders.col.billed': 'Zafakturowano',
    'orders.col.returned': 'Zwrócono',
    'orders.col.lineLeft': 'Pozostało',
    'orders.status.draft': 'Szkic',
    'orders.status.confirmed': 'Potwierdzone',
    'orders.status.closed': 'Zamknięte',
    'orders.status.cancelled': 'Anulowane',
    'orders.state.open': 'Nie wydano',
    'orders.state.partlyDone': 'Częściowo wydane lub zafakturowane',
    'orders.state.delivered': 'Wydane, nie w pełni zafakturowane',
    'orders.state.billed': 'Zafakturowane, nie w pełni wydane',
    'orders.state.completed': 'Zrealizowane',
    // #75 (S3-5, lead ui r101): an order with nothing to deliver (services
    // only), sales or purchase alike.
    'orders.state.toBill': 'Do zafakturowania',
    'orders.state.partlyBilled': 'Częściowo zafakturowane',
    'orders.state.purchase.open': 'Nie przyjęto',
    'orders.state.purchase.partlyDone': 'Częściowo przyjęte lub zafakturowane',
    'orders.state.purchase.delivered': 'Przyjęte, nie w pełni zafakturowane',
    'orders.state.purchase.billed': 'Zafakturowane, nie w pełni przyjęte',
    'orders.left.toDeliver.one': '{count} pozycja do wydania',
    'orders.left.toDeliver.few': '{count} pozycje do wydania',
    'orders.left.toDeliver.many': '{count} pozycji do wydania',
    'orders.left.toDeliver.other': '{count} pozycji do wydania',
    'orders.left.toReceive.one': '{count} pozycja do przyjęcia',
    'orders.left.toReceive.few': '{count} pozycje do przyjęcia',
    'orders.left.toReceive.many': '{count} pozycji do przyjęcia',
    'orders.left.toReceive.other': '{count} pozycji do przyjęcia',
    'orders.left.toBill.one': '{count} pozycja do zafakturowania',
    'orders.left.toBill.few': '{count} pozycje do zafakturowania',
    'orders.left.toBill.many': '{count} pozycji do zafakturowania',
    'orders.left.toBill.other': '{count} pozycji do zafakturowania',
    'orders.left.none': 'Nic nie pozostało',
    'orders.lineLeft.toDeliver': '{quantity} do wydania',
    'orders.lineLeft.toReceive': '{quantity} do przyjęcia',
    'orders.lineLeft.toBill': '{quantity} do zafakturowania',
    'orders.notStock': 'To nie jest towar magazynowy: nic do wydania',
    'orders.inDrafts': '{quantity} w wersjach roboczych',
    'orders.returned.split.sales':
      '{delivery} towaru zwrócono, {billing} skorygowano',
    'orders.returned.split.purchase':
      '{delivery} towaru odesłano, {billing} skorygowano',
    'orders.back': 'Wszystkie zamówienia',
    'orders.neverPosts':
      'Zamówienie nigdy nie jest księgowane. To, co z niego powstaje (faktury, wydania, przyjęcia), trafia do Ciebie do zatwierdzenia jak każdy inny dokument.',
    'orders.ended.closed':
      'Zamknięte: nic więcej nie jest oczekiwane. Powód: {reason}',
    'orders.ended.cancelled': 'Anulowane. Powód: {reason}',
    'orders.noReason': 'nie podano powodu',
    'orders.expected.sales': 'Wydać do',
    'orders.expected.purchase': 'Oczekiwane do',
    'orders.rateInfo': 'kurs {rate}, informacyjnie',
    'orders.paymentTerms': 'Termin płatności',
    'orders.days': '{days} dni',
    'orders.fromQuote': 'Z oferty',
    'orders.netTotal': 'Razem netto',
    'orders.grandTotal': 'Razem brutto',
    'orders.terms': 'Warunki',
    'orders.documents': 'Utworzone z tego zamówienia',
    'orders.noDocuments': 'Nic jeszcze z niego nie utworzono.',
    'orders.made.draft': 'Szkic',
    'orders.made.posted': 'Zaksięgowany',
    'orders.made.cancelled': 'Anulowany',
    'orders.refusal.ORDER_QUANTITY_REFUSED':
      'Nie wysłano do zatwierdzenia: te dokumenty przekroczyłyby zamówioną ilość pozycji zamówienia (licząc to, co wydano lub zafakturowano wcześniej).',
    // #46: several companies.
    'nav.companies': 'Firmy',
    'companies.title': 'Firmy',
    'companies.intro':
      'Każda firma ma własne księgi i dwa własne klucze: klucz zatwierdzającego dla Ciebie i klucz agenta dla jej agenta.',
    'companies.current': 'Jesteś zalogowany do',
    'companies.switchHow':
      'Aby pracować w innej firmie, wyloguj się i zaloguj kluczem zatwierdzającego tej firmy. Pacioli nie przechowuje klucza innej firmy.',
    'companies.switch': 'Wyloguj się, aby zmienić firmę',
    'companies.notOwner':
      'Tylko właściciel instalacji (klucz zatwierdzającego pierwszej firmy) widzi wszystkie firmy i zakłada nowe.',
    'companies.list': 'Wszystkie firmy',
    'companies.group.current': 'Zalogowano do',
    'companies.col.name': 'Firma',
    'companies.col.id': 'Identyfikator',
    'companies.col.country': 'Kraj',
    'companies.col.currency': 'Waluta',
    'companies.thisOne': 'ta firma',
    'companies.brokenTitle': 'Foldery, których nie otwarto',
    'companies.broken.incomplete':
      'niekompletny: w folderze brakuje pliku lub kluczy',
    'companies.broken.company_limit':
      'nie otwarto: osiągnięto limit firm otwartych jednocześnie (PACIOLI_MAX_OPEN_COMPANIES)',
    'companies.broken.open_failed':
      'nie udało się otworzyć pliku (przyczyna jest w dzienniku serwera)',
    'companies.broken.duplicate_tokens':
      'folder ma ten sam klucz co inny folder, więc go nie otwarto: przenieś w inne miejsce wszystkie oprócz jednego',
    'companies.broken.whatif_copy':
      'jej plik to kopia „co jeśli”, która nigdy nie otwiera się jako księgi firmy: odłóż własny plik firmy na miejsce albo przywróć go z kopii zapasowej (backups/)',
    'companies.made': 'Utworzono {name}.',
    'companies.token.approverToken': 'Jej klucz zatwierdzającego',
    'companies.token.approverTokenHelp':
      'Twój: logujesz się nim do tej firmy i zatwierdzasz. Nigdy nie dawaj go agentowi.',
    'companies.token.agentToken': 'Jej klucz agenta',
    'companies.token.agentTokenHelp':
      'Tylko dla agenta tej firmy: z nim agent przygotowuje dokumenty, nigdy nie zatwierdza.',
    'companies.notAgain':
      'Pokazane tylko na tej stronie. Możesz je pokazać ponownie z listy; każde pokazanie jest zapisywane.',
    'companies.saved': 'Zapisałem oba',
    'companies.new.title': 'Nowa firma',
    'companies.new.intro':
      'Osobna firma w tej instalacji, z własnymi księgami i kluczami.',
    'companies.new.advanced': 'Zaawansowane',
    'companies.keyRule':
      'Klucz agenta każdej otwartej firmy oraz klucz zatwierdzającego kolejnej firmy można tu pokazać ponownie; każde pokazanie jest zapisywane. Twój własny klucz zatwierdzającego i klucz logowania kasjera nie są nigdy pokazywane ponownie.',
    'companies.new.id': 'Jej identyfikator',
    'companies.new.idHelp':
      'Małe litery, cyfry i myślniki, najwyżej 40; nazywa folder firmy.',
    'companies.new.idRequired': 'Podaj identyfikator.',
    'companies.new.idBad':
      'Tylko małe litery, cyfry i myślniki, najwyżej 40, i nie „main”.',
    'companies.new.nameRequired': 'Podaj nazwę firmy.',
    'companies.new.countryRequired': 'Podaj kraj.',
    'companies.new.countryHelp':
      'Po angielsku, tak jak na stronie konfiguracji, np. Vietnam, India, United States.',
    'companies.new.currencyHelp': 'Opcjonalnie: domyślnie waluta kraju.',
    'companies.new.send': 'Utwórz firmę',
    'companies.refused.ownerOnly':
      'Tylko właściciel instalacji (klucz zatwierdzającego pierwszej firmy) zakłada firmy.',
    'companies.refused.id':
      'Tego identyfikatora nie można użyć: małe litery, cyfry i myślniki, najwyżej 40, nie „main”.',
    'companies.refused.exists': 'Firma o tym identyfikatorze już istnieje.',
    'companies.refused.fields': 'Firma potrzebuje nazwy i kraju.',
    'companies.refused.limit':
      'Otwarto już tyle firm, ile może być otwartych jednocześnie. Zapytaj osobę prowadzącą tę instalację.',
    'companies.refused.noDataDir':
      'Własna firma tej instalacji nie jest jeszcze w pliku, więc nie można założyć kolejnej.',
    'companies.col.actions': 'Co możesz zrobić',
    'companies.col.archivedAt': 'Zarchiwizowano',
    'companies.rename': 'Zmień nazwę',
    'companies.archive': 'Archiwizuj',
    'companies.unarchive': 'Przywróć',
    'companies.reveal': 'Pokaż klucz zatwierdzającego',
    'companies.archivedTitle': 'Zarchiwizowane firmy',
    'companies.archivedIntro':
      'Zostają na dysku, nieotwierane. Przywrócenie najpierw robi kopię zapasową firmy, potem ją otwiera.',
    'companies.revealed': 'Klucz zatwierdzającego firmy {name}',
    'companies.revealedNotAgain':
      'Pokazany tylko na tej stronie. Możesz go pokazać ponownie z listy; każde pokazanie jest zapisywane.',
    'companies.revealedSaved': 'Zapisałem go',
    'companies.new.chooseCountry': 'Wybierz kraj',
    'companies.new.countryListHelp':
      'Waluta, plan kont i rok obrotowy wynikają z kraju; zmień je w razie potrzeby.',
    'companies.act.title.rename': 'Zmień nazwę: {name}',
    'companies.act.title.archive': 'Archiwizuj: {name}',
    'companies.act.title.unarchive': 'Przywróć: {name}',
    'companies.act.title.reveal': 'Klucz zatwierdzającego: {name}',
    'companies.act.what.rename':
      'Tylko nazwa firmy; jej identyfikator, księgi i klucze zostają.',
    // tools r124 (lead r122 S4): the workspace is free only when it holds one.
    'companies.act.what.archive':
      '{name} zostanie zamknięta: jej klucze przestaną działać i nie będzie się otwierać. Księgi zostają na dysku. Zatwierdzone, a niezaksięgowane dokumenty to blokują.',
    'companies.act.what.archiveLinked':
      '{name} zostanie zamknięta: jej klucze przestaną działać, nie będzie się otwierać, a obszar roboczy {slug} zostanie zwolniony dla innej firmy. Księgi zostają na dysku. Zatwierdzone, a niezaksięgowane dokumenty to blokują.',
    'companies.act.what.unarchive':
      'Najpierw kopia zapasowa {name}, potem ponowne otwarcie z jej własnymi kluczami, bez połączonego obszaru roboczego.',
    'companies.act.what.reveal':
      'Klucz zatwierdzającego pojawi się tylko na tej stronie, a pokazanie zostanie zapisane. Kto go ma, zatwierdza za {name}: nigdy nie dawaj go agentowi.',
    'companies.act.send.rename': 'Zmień nazwę',
    'companies.act.send.archive': 'Archiwizuj',
    'companies.act.send.unarchive': 'Przywróć',
    'companies.act.send.reveal': 'Pokaż go',
    'companies.act.reason': 'Powód',
    'companies.act.reasonHelp':
      'Zapisany w dzienniku działań, z Twoim imieniem ({name}).',
    'companies.act.reasonRequired': 'Podaj powód.',
    'companies.rename.name': 'Nowa nazwa',
    'companies.rename.required': 'Podaj nazwę.',
    'companies.rename.tooLong': 'Najwyżej 200 znaków.',
    'companies.done.archived': 'Zarchiwizowano: {name}.',
    'companies.done.unarchived':
      '{name} jest znowu otwarta. Najpierw kopia zapasowa: {backup}',
    'companies.done.unarchivedNoBackup':
      '{name} jest znowu otwarta. Kopia zapasowa nie była potrzebna: {reason}.',
    'companies.done.renamed': 'Zmieniono nazwę: {before} to teraz {after}.',
    'companies.pending.approvals': 'Zatwierdzenia:',
    'companies.pending.batches': 'Partie:',
    'companies.pending.where':
      'Należą do tamtej firmy: zaloguj się jej kluczem zatwierdzającego, aby je zaksięgować albo odrzucić, potem ją zarchiwizuj.',
    'companies.refused.ownerFields':
      'Działanie wymaga Twojego imienia i powodu.',
    'companies.refused.notFound': 'Nie ma takiej firmy.',
    'companies.refused.archived': 'Ta firma jest zarchiwizowana.',
    'companies.refused.notArchived': 'Ta firma nie jest zarchiwizowana.',
    'companies.refused.hasPending':
      'Ta firma ma zatwierdzone, a jeszcze niezaksięgowane dokumenty.',
    'companies.refused.busy':
      'Ta firma wciąż obsługuje żądania; nic się nie zmieniło. Spróbuj za chwilę.',
    'companies.refused.mainNotArchivable':
      'Własnej firmy tej instalacji nie można zarchiwizować.',
    'companies.refused.mainTokenNotShown':
      'Klucz zatwierdzającego własnej firmy instalacji nie jest tu pokazywany.',
    'companies.refused.confirmRequired':
      'Pokazanie klucza wymaga Twojego potwierdzenia.',
    'companies.refused.backupFailed':
      'Kopia zapasowa się nie udała, więc nic nie otwarto.',
    'companies.refused.notReady':
      'Plik tej firmy wciąż się otwiera; spróbuj za chwilę.',
    'companies.refused.incomplete':
      'W folderze tej firmy brakuje klucza; nic nie otwarto.',
    'companies.refused.tokenTaken':
      'Klucz tej firmy należy już do innej firmy; każda firma ma własne.',
    'companies.refused.tokenRequired':
      'Ta instalacja ma kilka firm: zaloguj się kluczem tej firmy.',
    'companies.refused.mismatch': 'Klucz jest innej firmy.',
    'companies.refused.archiveFailed':
      'Archiwizacja nie powiodła się po zamknięciu firmy: firma pozostaje zamknięta, a jej klucze są odrzucane. Uruchom Pacioli ponownie, aby ją otworzyć.',
    'companies.refused.duplicateTokens':
      'Inny folder też ma klucze tej firmy, więc nic nie otwarto. Przenieś kopię w inne miejsce i przywróć ponownie.',
    'companies.refused.whatIfCopy':
      'Plik tej firmy to kopia „co jeśli”, która nigdy nie otwiera się jako księgi firmy, więc nic nie otwarto. Odłóż własny plik firmy na miejsce i przywróć ponownie.',
    // #83 (lead r101): a company and its RealTimeX workspace.
    'companies.refused.workspaceSlug':
      'Pacioli nie może zapisać takiej nazwy obszaru roboczego: użyj liter, cyfr, kropek, myślników lub podkreśleń, najwyżej 100 znaków.',
    'companies.refused.companyBound':
      'Ta firma jest już połączona z obszarem roboczym. Najpierw go odłącz.',
    'companies.refused.workspaceHasCompany':
      'Ten obszar roboczy prowadzi już księgi innej firmy. Jeden obszar roboczy prowadzi jedną firmę.',
    'companies.refused.companyNotBound':
      'Ta firma nie jest połączona z żadnym obszarem roboczym.',
    'companies.refused.workspaceHeader':
      'Wywołanie podało obszar roboczy, którego Pacioli nie może odczytać.',
    'companies.refused.workspaceNotSaved':
      'Pacioli nie zapisał obszaru roboczego. Spróbuj ponownie za chwilę.',
    'companies.refused.agentKeyInEnv':
      'Klucz agenta firmy głównej jest ustawiony w PACIOLI_AGENT_TOOL_TOKEN, w środowisku, z którym uruchomiono Pacioli, a nie w jego folderze danych, więc nie można go tu wymienić. Zmień go tam i uruchom Pacioli ponownie.',
    'companies.refused.ownerActNotRecorded':
      'Zostało to zrobione, ale Pacioli nie mógł zapisać tego w dzienniku właściciela. Odśwież Firmy, aby zobaczyć stan; jeśli klucz agenta wymieniono, Pokaż klucz agenta poda nowy.',
    'companies.refused.workspaceRequired':
      'Ta firma jest połączona z obszarem roboczym, a wywołanie żadnego nie podało.',
    'companies.refused.workspaceMismatch':
      'Ta firma jest połączona z innym obszarem roboczym.',
    'action.confirm': 'POTWIERDZENIE ZAMÓWIENIA',
    'doc.confirmBudget':
      'Zatwierdzenie czyni ten budżet oficjalnym dokładnie tak, jak pokazano. Nic nie księguje.',
    'doc.confirm':
      'Zatwierdzenie pozwala potwierdzić to zamówienie zakupu dokładnie tak, jak pokazano. Nic nie księguje.',
    'list.actionFilter': 'Działanie',
    'list.action.all': 'Każde działanie',
    'list.action.submit': 'Księgowanie',
    'list.action.cancel': 'Anulowanie',
    'list.action.confirm': 'Potwierdzenie zamówienia',
    'confirm.title': 'Zatwierdź potwierdzenie {name}',
    'confirm.expected': 'Oczekiwane {date}',
    'confirm.rate': '{currency} po kursie {rate} (kurs zamówienia)',
    'confirm.col.unit': 'Jednostka',
    'confirm.taxRow': 'Podatek {account} ({rate}%)',
    'confirm.taxRowNoRate': 'Podatek {account}',
    'confirm.total': 'Razem {currency}',
    'confirm.company.above':
      'W {currency}: {total}, powyżej progu zatwierdzenia {threshold}.',
    'confirm.company.notAbove':
      'W {currency}: {total}, obecnie nie powyżej progu zatwierdzenia {threshold}: zatwierdzenie nie jest już potrzebne.',
    'confirm.company.noThreshold':
      'W {currency}: {total}. Obecnie nie ustawiono progu zatwierdzenia.',
    'confirm.company.unknown':
      'Suma w {currency} nie jest znana (zamówienie w obcej walucie bez kursu).',
    'confirm.postsNothing':
      'Potwierdzenie zamówienia nic nie księguje: nie powstaje żaden zapis, ani teraz, ani przy potwierdzeniu.',
    'settings.threshold.title': 'Zatwierdzanie zamówień zakupu',
    'settings.threshold.what':
      'Zamówienie zakupu, którego suma w walucie firmy przekracza tę kwotę, można potwierdzić dopiero po zatwierdzeniu przez człowieka. Agenci nie mogą tego zmienić.',
    'settings.threshold.state': 'Zatwierdzanie: {state}',
    'settings.threshold.none': 'wyłączone (żadne zamówienie go nie wymaga)',
    'settings.threshold.zero': 'każde zamówienie zakupu o dodatniej sumie',
    'settings.threshold.above': 'zamówienia zakupu powyżej {amount}',
    'settings.threshold.amount': 'Kwota w {currency}',
    'settings.threshold.zeroHelp':
      '0 oznacza, że każde zamówienie zakupu o dodatniej sumie wymaga zatwierdzenia. Wyczyść próg, aby żadne nie wymagało.',
    'settings.threshold.badAmount':
      'Kwota 0 lub większa, najwyżej 6 miejsc po przecinku.',
    'settings.threshold.set': 'Ustaw próg',
    'settings.threshold.clear': 'Wyczyść próg',
    'settings.threshold.changed':
      'Zatwierdzanie to teraz: {state} (zapisano jako {id}).',
    'settings.threshold.confirmSet': 'Ustawić próg zatwierdzenia: {state}?',
    'settings.threshold.confirmClear': 'Wyczyścić próg zatwierdzenia?',
    'settings.threshold.confirmWhat':
      'Dotyczy każdego zamówienia zakupu potwierdzanego od teraz; zamówienia już potwierdzone zachowują swoje zatwierdzenie.',
    'orders.signOff.needed': 'Wymaga zatwierdzenia',
    'orders.signOff.approval': 'Zatwierdzenie: {status}.',
    'orders.signOff.none':
      'Wymaga zatwierdzenia przez człowieka przed potwierdzeniem; jeszcze o nie nie poproszono.',
    'orders.signOff.used': 'Potwierdzone w ramach zatwierdzenia',
    'orders.refusal.SIGN_OFF_NOT_NEEDED':
      'To zamówienie zakupu nie wymaga zatwierdzenia: jego suma w walucie firmy nie przekracza progu (albo próg nie jest ustawiony). Można je potwierdzić bez zatwierdzenia.',
    'orders.refusal.APPROVAL_REQUIRED':
      'Potwierdzenie tego zamówienia zakupu wymaga najpierw zatwierdzenia przez człowieka: suma przekracza próg.',
    'orders.refusal.AMEND_NEEDS_SIGNOFF':
      'Ta zmiana wymagałaby nowego zatwierdzenia: zamówienie potwierdzone z zatwierdzeniem można tylko zmniejszyć, a potwierdzone bez niego nie może przekroczyć progu. Nic nie zmieniono; resztę zamów drugim zamówieniem zakupu.',
    'orders.refusal.RATE_REQUIRED':
      'To zamówienie zakupu jest w obcej walucie i nie ma kursu: ustaw kurs, aby porównać sumę z progiem zatwierdzenia.',
    'dims.costCenter': 'Centrum kosztów: {name}',
    'dims.project': 'Projekt: {name}',
    'dims.donorRestriction': 'Ograniczenie darczyńcy: {name}',
    'dims.purpose.member-goods': 'Dla członków: dostawa towarów',
    'dims.purpose.member-services': 'Dla członków: usługi',
    'dims.purpose.member-produce': 'Dla członków: przechowanie, przetworzenie lub sprzedaż ich produktów',
    'dims.purpose.member-brokering': 'Dla członków: pośrednictwo',
    'dims.purpose.member-loan': 'Dla członków: pożyczka wewnętrzna',
    'dims.purpose.others': 'Dla działalności z innymi',
    'dims.purpose.fund': 'Dla funduszu niepodzielnego',
    'nav.dimensions': 'Centra kosztów i projekty',
    'dims.title': 'Centra kosztów i projekty',
    'dims.intro':
      'Czym mogą być centrum kosztów i projekt pozycji. Agent tworzy je i zmienia swoimi narzędziami, z zapisem; ta strona je tylko pokazuje.',
    'dims.costCenters': 'Centra kosztów',
    'dims.leavesOnly':
      'Pozycja przyjmuje centrum kosztów, które nie jest grupą ani nie jest wyłączone: grupy zawierają inne centra.',
    'dims.noCostCenters': 'Brak centrów kosztów.',
    'dims.group': 'grupa',
    'dims.disabled': 'wyłączone',
    'dims.projects': 'Projekty',
    'dims.noProjects': 'Brak projektów.',
    'dims.col.project': 'Projekt',
    'dims.col.party': 'Kontrahent',
    'dims.col.status': 'Status',
    'dims.col.income': 'Przychody',
    'dims.col.cost': 'Koszty',
    'dims.ytd': 'Od początku roku, {from} – {to}',
    'dims.toPl': 'Rachunek zysków i strat według centrów kosztów',
    'dims.unassigned':
      'Bez przypisanego centrum: przychody {income} · koszty {cost}',
    'dims.open': 'otwarty',
    'dims.closed': 'zamknięty',
    'cashiers.refused.tokenInvalid':
      'Ten login kasjera nie działa: został cofnięty, jest nieznany albo należy do firmy, która nie jest otwarta. Poproś zatwierdzającego o nowy.',
    'cashiers.refused.notAllowed':
      'Login kasjera działa tylko przy kasie; to wymaga klucza zatwierdzającego.',
    'cashiers.refused.fields':
      'Podaj imię i nazwisko kasjera: najwyżej 140 znaków, bez znaków sterujących.',
    'cashiers.refused.approverFields':
      'Działanie wymaga Twojego imienia i powodu.',
    'cashiers.refused.notFound': 'Nie ma takiego kasjera.',
    'cashiers.refused.revoked': 'Login tego kasjera jest już cofnięty.',
    'cashiers.refused.noId':
      'Nie znaleziono wolnego identyfikatora kasjera; spróbuj ponownie.',
    'draft.col.costCenter': 'Centrum kosztów (opcjonalnie)',
    'draft.col.project': 'Projekt (opcjonalnie)',
    'draft.dims.costCenterDefault':
      'Domyślne (z pozycji lub konta, jeśli jest)',
    'draft.dims.projectNone': 'Brak',
    'draft.dims.componentHelp': 'Wymagany, gdy wiersz wydaje środki z funduszu rezerwowego.',
    'draft.dims.componentsNoneYet': 'Brak elementów. Poproś agenta o dodanie elementów funduszu rezerwowego, np. „Wymiana dachu”.',
    'draft.issue.itemTwice':
      'Ta pozycja jest już w wierszu {n}, z tym samym centrum kosztów i projektem: połącz wiersze albo nadaj temu wierszowi inne centrum kosztów lub projekt.',
    'dims.refused.group':
      'To centrum kosztów jest grupą: wybierz jedno z centrów pod nią.',
    'dims.refused.disabled': 'To centrum kosztów jest wyłączone.',
    'dims.refused.projectClosed': 'Ten projekt jest zamknięty.',
    'dims.refused.projectDisabled': 'Ten projekt jest wyłączony.',
    'dims.refused.balanceSheet':
      'Centrum kosztów lub projekt można podać tylko w wierszu przychodu lub kosztu; konto tego wiersza nie jest żadnym z nich.',
    // issue 104 P2 (core2 r178): COMPONENT_REQUIRED, at the line's Component.
    'dims.refused.componentRequired': 'Ten wiersz wydaje środki z funduszu rezerwowego, więc musi wskazać swój element, np. „Wymiana dachu”. Wybierz go w polu Element albo poproś agenta o dodanie nowego.',
    'dims.refused.inUse':
      'To centrum kosztów lub projekt jest w użyciu, więc nie można go tak zmienić.',
    'dims.refused.unknown': 'Nie ma takiego centrum kosztów.',
    'dims.refused.projectUnknown': 'Nie ma takiego projektu.',
    'dims.refused.defaultUnknown':
      'Podane domyślne centrum kosztów nie istnieje.',
    'dims.refused.defaultGroup':
      'Domyślne centrum kosztów nie może być grupą: wybierz jedno z centrów pod nią.',
    'dims.refused.defaultDisabled':
      'Domyślne centrum kosztów nie może być wyłączone.',
    'pl.groupBy': 'Kolumny',
    'pl.groupBy.none': 'Według okresów',
    'pl.groupBy.costCenter': 'Według centrów kosztów',
    'pl.groupBy.project': 'Według projektów',
    'pl.unassigned': 'Nieprzypisane',
    'pl.groupedNote.costCenter':
      'Kolumna dla każdego centrum kosztów występującego w tych datach, potem Nieprzypisane (wiersze bez centrum), potem suma. Wynik grupy: wybierz Według okresów i filtruj według grupy.',
    'pl.groupedNote.project':
      'Kolumna dla każdego projektu występującego w tych datach, potem Nieprzypisane (wiersze bez projektu), potem suma.',
    'report.costCenter': 'Centrum kosztów',
    'report.project': 'Projekt',
    'hoa.draft.col.project': 'Element',
    'hoa.draft.dims.projectNone': 'Brak',
    'hoa.dims.project': 'Element: {name}',
    'hoa.report.project': 'Element',
    'hoa.ledger.filter.project': 'element {name}',
    'fundTransfer.title': 'Przeniesienie między funduszami',
    'fundTransfer.moves': 'Przenosi {amount} z funduszu „{from}” do funduszu „{to}”. Nic nie jest wydawane.',
    'report.dimAll': 'Wszystkie',
    'report.dimNone': 'Bez przypisania',
    'report.groupBy': 'Sumuj według',
    'report.groupBy.none': 'Bez sumowania',
    'report.groupBy.costCenter': 'Centrum kosztów',
    'report.groupBy.project': 'Projekt',
    'signin.cashier':
      'To login kasjera: zobaczysz tylko kasę, pod własnym imieniem i nazwiskiem.',
    'app.signedInAsCashier': 'Kasjer: {name}',
    'nav.tillCashiers': 'Kasjerzy',
    'nav.cardClearing': 'Wpływy z kart w drodze',
    'cashiers.title': 'Kasjerzy',
    'cashiers.intro':
      'Każdy kasjer loguje się do kasy własnym loginem. Otwiera on tylko kasę: bez zatwierdzeń, bez ksiąg. Możesz go w każdej chwili cofnąć.',
    'cashiers.list': 'Kasjerzy tej firmy',
    'cashiers.none':
      'Nie ma jeszcze kasjerów. Dopóki go nie dodasz, kasa otwiera się tylko z twoim loginem.',
    'cashiers.count.one': 'Kasjerzy: {count}',
    'cashiers.count.few': 'Kasjerzy: {count}',
    'cashiers.count.many': 'Kasjerzy: {count}',
    'cashiers.count.other': 'Kasjerzy: {count}',
    'cashiers.col.name': 'Kasjer',
    'cashiers.col.made': 'Dodano',
    'cashiers.col.state': 'Login',
    'cashiers.madeBy': '{at}, przez {by}',
    'cashiers.active': 'Aktywny',
    'cashiers.revokedAt': 'Cofnięty {at} przez {by}: {reason}',
    'cashiers.revoke': 'Cofnij',
    'cashiers.revokeTitle': 'Cofnąć login kasjera {name}?',
    'cashiers.revokeWhat':
      'Od następnego kroku kasa go odrzuci. Nie da się tego odwrócić: aby przywrócić kasjera, dodaj go ponownie z nowym loginem.',
    'cashiers.revoked': 'Login kasjera {name} jest cofnięty.',
    'cashiers.added': 'Dodano: {name}.',
    'cashiers.reasonRequired': 'Podaj powód.',
    'cashiers.new.title': 'Dodaj kasjera',
    'cashiers.new.intro':
      'Login kasjera dostaniesz raz, zaraz potem. Przekaż go osobiście; Pacioli nigdy go już nie pokaże.',
    'cashiers.new.name': 'Imię i nazwisko kasjera',
    'cashiers.new.nameRequired': 'Wpisz imię i nazwisko kasjera.',
    'cashiers.new.nameBad': 'Od 1 do 140 znaków, w jednym wierszu.',
    'cashiers.new.send': 'Dodaj kasjera',
    'cashiers.made.title': 'Login kasjera {name}',
    'cashiers.made.once':
      'Pokazujemy go tylko ten jeden raz. Skopiuj go teraz i przekaż kasjerowi.',
    'cashiers.made.token': 'Login kasjera',
    'cashiers.made.tokenHelp':
      'Każdy, kto go ma, może używać kasy jako ten kasjer. Jeśli zginie, cofnij go i dodaj kasjera ponownie.',
    'cashiers.made.done': 'Gotowe, mam go',
    'till.refusal.SESSION_NOT_YOURS':
      'Tę zmianę otworzył inny kasjer: tylko on może na niej pracować.',
    'till.refusal.SESSION_NOT_YOURS_OWNER':
      'Tę zmianę otworzył właściciel: kasjer pracuje tylko na zmianie, którą sam otworzył. Poproś właściciela o jej zamknięcie i zatwierdzenie zamknięcia, a potem otwórz własną.',
    'till.refusal.SESSION_NOT_YOURS_OWNER_VIEW':
      'Tę zmianę otworzył właściciel: kasjer widzi tylko zmiany, które sam otworzył.',
    'till.refusal.NOT_A_TILL_SALE':
      'To nie jest sprzedaż z kasy: kasjer drukuje tylko potwierdzenia sprzedaży ze zmiany, którą sam otworzył.',
    'till.refusal.SESSION_CASHIER_ONLY':
      'To zmiana kasjera: zatwierdzający może ją zamknąć lub odrzucić, ale nie może na niej sprzedawać ani przyjmować zwrotów.',
    'cashiers.someone': 'kasjer',
    'own.draftedByCashier':
      'Przygotowane przy kasie, własnym logowaniem kasjera, przez: {name}',
    'own.draftedAtTill': 'przygotowane przy kasie przez kasjera',
    'own.countedForCashier':
      'Kasę policzył(a) i zamknął(-ęła): {counted}; kasjer: {name}',
    'own.countedForCashierAsked':
      'Kasę policzył(a) i zamknął(-ęła): {counted}; kasjer: {name}; ponownie prosi: {second}',
    'own.draftedAtTillByTwo':
      'Zmianę zamknęła osoba: {name}; ponownie o zatwierdzenie prosi: {second}',
    'own.draftedAtTillBy': 'Przygotowane przy kasie przez: {name}',
    'till.signInMark': 'logowanie kasjera',
    'till.cashierOnly':
      'Tę zmianę otworzył(a) własnym logowaniem kasjera {name}: tylko ta osoba sprzedaje i przyjmuje zwroty na tej zmianie. Możesz ją zamknąć albo anulować na niej sprzedaż.',
    'till.sessions.introCashier':
      'Zmiany otwarte Twoim logowaniem, od najnowszej: każda od otwarcia do zamknięcia, potem decyzja zatwierdzającego.',
    // #71 S2-6, S4-1 (ui r91 U1): the Menu, the account menu, tab titles.
    'app.menu': 'Menu',
    'app.sections': 'Sekcje',
    'app.accountOf': 'Konto: {name}',
    'app.preferences': 'Język i motyw',
    'page.document': 'Dokument',
    // #71 (ui r94): the sidebar's groups, Hide, the panel's Close, the role.
    'nav.group.trading': 'Handel',
    // Task vn12 piece 7: an owner's menu, without a chart of accounts.
    'nav.accountant': 'Dla księgowego',
    'accountant.intro': 'Strony z numerami kont, dla osoby, która sprawdza Twoje księgi.',
    'nav.books': 'Księgi i formularze',
    'nav.tax': 'Podatki',
    'nav.group.booksTax': 'Księgi i podatki',
    'nav.about.schedules': 'Koszty i przychody rozłożone na kilka miesięcy.',
    'nav.about.stockTie': 'Wartość zapasów obok kont zapasów.',
    'nav.about.rnb': 'Towary przyjęte, na które nie ma jeszcze faktury.',
    'nav.group.books': 'Księgi',
    'nav.group.manage': 'Zarządzanie',
    // G3 S6 (D3): Reports' and Lists' own pages: intros, headings, one line per link.
    'reports.intro':
      'Sprawozdania, księgi, deklaracje i formularze, każde na osobnej stronie.',
    'lists.intro':
      'Ceny, kontakty, szablony podatków i inne listy, z których korzystają Twoje dokumenty.',
    'nav.part.statements': 'Sprawozdania',
    'nav.part.ledgers': 'Księgi',
    'nav.part.tax': 'Deklaracje i formularze',
    'nav.part.planning': 'Planowanie',
    'nav.part.giving': 'Darowizny i granty',
    'nav.part.people': 'Klienci i dostawcy',
    'nav.part.selling': 'Sprzedaż',
    'nav.part.accounts': 'Konta i podatki',
    'nav.part.association': 'Stowarzyszenie',
    'nav.part.cooperative': 'Spółdzielnia',
    // task set5 (issue 147): the registers' pages under Lists.
    'nav.part.sCorporation': 'Spółka typu S',
    'nav.part.partnership': 'Spółka osobowa',
    'nav.shareholders': 'Udziałowcy',
    'nav.about.shareholders': 'Kto ma udziały w firmie i każda zmiana.',
    'nav.partners': 'Wspólnicy',
    'nav.about.partners':
      'Wspólnicy, ich udziały w zysku i stratach oraz każda zmiana.',
    'shareholders.intro':
      'Kto ma udziały w firmie w danym dniu i każda zmiana.',
    'shareholders.notSCorp':
      'Ta firma nie jest spółką typu S, więc nie prowadzi rejestru udziałowców. Jej forma prawna jest w Ustawieniach.',
    'shareholders.notSCorpApprover':
      'Ta firma nie jest spółką typu S, więc nie prowadzi rejestru udziałowców. Jej formę prawną ustawia właściciel w Ustawieniach.',
    'shareholders.aaaLink': 'AAA na początek roku w Ustawieniach',
    'partners.intro':
      'Wspólnicy spółki osobowej i udział każdego w zysku i w stratach od dnia, od którego liczy się zmiana. Formularz 1065 i K-1 każdego wspólnika dzielą rok według tych udziałów.',
    'partners.notPartnership':
      'Ta firma nie jest spółką osobową, więc nie prowadzi rejestru wspólników. Jej forma prawna jest w Ustawieniach.',
    'partners.notPartnershipApprover':
      'Ta firma nie jest spółką osobową, więc nie prowadzi rejestru wspólników. Jej formę prawną ustawia właściciel w Ustawieniach.',
    'partners.allocLink':
      'Podział roku przy zmianie udziałów, w Ustawieniach',
    'partners.ownerOnly':
      'Wspólników i ich udziały zapisuje tylko właściciel, zawsze z powodem, a każda zmiana trafia do dziennika.',
    'settings.owners.andMore.one': 'i jeszcze {count}',
    'settings.owners.andMore.few': 'i jeszcze {count}',
    'settings.owners.andMore.many': 'i jeszcze {count}',
    'settings.owners.andMore.other': 'i jeszcze {count}',
    'distChecks.wages.pageLink': 'stronie Udziałowcy',
    'f1065.check.recordPage': 'Zapisz na stronie Wspólnicy',
    'f1065.refused.recordPartnersPage':
      'Zapisz wspólników na stronie Wspólnicy',
    'nav.part.imports': 'Importy',
    'nav.about.household': 'Przychody, koszty i podatek działalności za rok.',
    'nav.about.profitAndLoss': 'Przychody, koszty i wynik za okres.',
    'nav.about.balanceSheet':
      'Co firma posiada i ile jest winna na dany dzień.',
    'nav.about.cashFlow': 'Skąd przyszła gotówka i na co poszła.',
    'nav.about.changesInEquity': 'Jak zmieniał się kapitał własny w okresie.',
    'nav.about.trialBalance': 'Saldo każdego konta, Winien obok Ma.',
    'nav.about.generalLedger': 'Każde księgowanie, według konta i daty.',
    'nav.about.accountingBooks':
      'Księgi rachunkowe wymagane przez przepisy Wietnamu.',
    'nav.about.statutoryForms':
      'Urzędowe formularze sprawozdań, wypełnione z ksiąg.',
    'nav.about.vat': 'Sprzedaż i zakupy z VAT, według faktur.',
    'nav.about.revenueTax': 'VAT i CIT jako % przychodu, według typu działalności.',
    'nav.about.vatReturn': 'Deklaracja VAT 01/GTGT, z ksiąg.',
    'nav.about.gstF5': 'Deklaracja GST Singapuru, z ksiąg.',
    'nav.about.pitReturn': 'Pobrany podatek dochodowy od osób fizycznych.',
    'nav.about.citQuarters': 'Zaliczki na CIT, kwartał po kwartale.',
    'nav.about.citReturn': 'Roczne zeznanie podatku CIT.',
    'nav.about.scheduleC':
      'Zysk lub strata jednoosobowej działalności (formularz 1040).',
    'nav.about.form1120': 'Zeznanie podatkowe korporacji typu C.',
    'nav.about.form1120s': 'Zeznanie podatkowe korporacji typu S.',
    'nav.about.form1065': 'Zeznanie o dochodach spółki osobowej.',
    'nav.about.gst': 'Faktury według kategorii GST, z podatkiem.',
    'nav.about.payrollTaxes': 'Podatki od wynagrodzeń w USA, podgląd z ksiąg.',
    'nav.about.budgets': 'Każdy budżet względem ksiąg, miesiąc po miesiącu.',
    'nav.about.projectComparison':
      'Projekty obok siebie, np. wydarzenie rok po roku.',
    'nav.about.donors': 'Wpłaty według darczyńców i ich potwierdzenia.',
    'nav.about.restrictions':
      'Darowizny z ograniczonym celem lub terminem i to, co zostało.',
    'nav.about.foundation':
      'Ile fundacja musi rozdysponować, jej inwestycje i granty.',
    'nav.about.prices': 'Co sprzedajesz, cenniki i jednostki.',
    'nav.about.pricing': 'Rabaty według reguł i kody kuponów.',
    'nav.about.loyalty': 'Co zdobywają klienci i ile wart jest punkt.',
    'nav.about.taxTemplates': 'Stawki i konta podatku na wierszach faktur.',
    'nav.about.contacts': 'Klienci, dostawcy i leady.',
    'nav.about.groupRefs':
      'Ustawienia wskazujące konto zbiorcze zamiast konta szczegółowego.',
    'nav.about.dimensions': 'Znaczniki do raportów według działu lub projektu.',
    'nav.about.overdue': 'Faktury po terminie, według klienta lub dostawcy.',
    'nav.about.collections':
      'Do kogo zadzwonić w tym tygodniu i dlaczego: faktury po terminie i z bliskim terminem, w kolejności.',
    'nav.about.units': 'Lokale stowarzyszenia i ich właściciele.',
    'nav.about.assessments': 'Jak stowarzyszenie obciąża właścicieli.',
    'nav.about.delinquent':
      'Lokale z zaległymi opłatami, od najstarszego długu.',
    'nav.about.coopMembers': 'Członkowie spółdzielni.',
    'nav.about.memberBusiness': 'Jaka część obrotów przypada na członków.',
    'nav.about.incomeDistribution': 'Jak dzielony jest dochód roku.',
    'nav.about.csvImports': 'Mapowania CSV i to, co z nimi zaimportowano.',
    'app.hideMenu': 'Ukryj menu',
    'app.closeMenu': 'Zamknij menu',
    'app.role.owner': 'Właściciel',
    'app.role.approver': 'Zatwierdzający',
    'app.role.cashier': 'Kasjer',
    // #71 (task 71): Sales and Purchases; the waiting count (Approvals, Menu).
    'nav.sales': 'Sprzedaż',
    'nav.purchases': 'Zakupy',
    'nav.waiting': 'Czeka: {count}',
    'app.menuWaiting': 'Czeka na zatwierdzenie: {count}',
    // #68 P2 (S1-1, S3-8, S3-11): odrzucone wywołania agenta i jego klucz.
    'agentAccess.reason.cashier_sign_ins':
      'Twój agent został odrzucony o {at}. Ta firma ma logowania kasjerów, więc twój agent potrzebuje teraz swojego klucza także na tym komputerze.',
    'agentAccess.reason.person_sign_ins':
      'Twój agent został odrzucony o {at}. Ta firma ma logowania zatwierdzających lub przeglądających, więc twój agent potrzebuje teraz swojego klucza także na tym komputerze.',
    'agentAccess.reason.approver_key':
      'Twój agent wysłał o {at} twój klucz zatwierdzającego. Pacioli go tu odrzucił, ale każdy, kto ma ten klucz, może zatwierdzać. Usuń go z agenta, daj agentowi jego klucz agenta i wymień swój klucz zatwierdzającego.',
    'agentAccess.reason.remote_bad_key':
      'Agent na innym komputerze został odrzucony o {at}: brak klucza albo klucz jest błędny.',
    'agentAccess.reason.no_key':
      'Wywołanie dotarło do Pacioli o {at} bez klucza firmy. Masz kilka firm, więc każdy agent potrzebuje klucza swojej firmy, także agent firmy głównej.',
    'agentAccess.reason.unknown_key':
      'Wywołanie o {at} wysłało klucz, który nie należy do żadnej firmy tutaj (stary albo błędnie wpisany).',
    'agentAccess.reason.archived_company':
      'Agent firmy {name} (zarchiwizowanej) został odrzucony o {at}: jego firma jest zarchiwizowana.',
    'agentAccess.reason.unopened_company':
      'Agent firmy {name} został odrzucony o {at}: folder jego firmy się nie otworzył (zobacz Firmy).',
    'agentAccess.short.cashier_sign_ins':
      'Brak klucza agenta: ta firma ma logowania kasjerów',
    'agentAccess.short.person_sign_ins':
      'Brak klucza agenta: ta firma ma logowania zatwierdzających lub przeglądających',
    'agentAccess.short.approver_key': 'Agent wysłał klucz zatwierdzającego',
    'agentAccess.short.remote_bad_key':
      'Z innego komputera: brak klucza albo klucz błędny',
    'agentAccess.short.no_key': 'Nie wysłano klucza firmy',
    'agentAccess.short.unknown_key': 'Klucz żadnej z firm',
    'agentAccess.short.archived_company':
      'Klucz firmy {name} (zarchiwizowanej)',
    'agentAccess.short.unopened_company':
      'Klucz firmy {name}, której folder się nie otworzył',
    // #83 (lead r101): klucz firmy i obszar roboczy RealTimeX.
    'agentAccess.reason.workspace_required':
      'Klucz agenta tej firmy przyszedł o {at} bez nazwy jej obszaru roboczego RealTimeX, więc Pacioli go odrzucił. Jeśli agent tej firmy wtedy pracował, pominął obszar roboczy: odrzuć ten alert. Jeśli nie, ktoś inny ma ten klucz: wymień go w Firmach.',
    'agentAccess.reason.workspace_mismatch':
      'Klucz agenta tej firmy przyszedł o {at} z innego obszaru roboczego RealTimeX, więc Pacioli go odrzucił. Jeśli przeniesiono tę firmę do nowego obszaru roboczego, odłącz stary w Firmach. Jeśli nie, klucz jest tam, gdzie nie powinien być: w RealTimeX, Ustawienia → Sekrety [Settings → Secrets], ogranicz go do obszaru roboczego tej firmy albo wymień go w Firmach.',
    'agentAccess.reason.workspace_has_company':
      'Klucz agenta tej firmy przyszedł o {at} z obszaru roboczego RealTimeX, który prowadzi księgi innej firmy, więc Pacioli go odrzucił: jeden obszar roboczy prowadzi jedną firmę. Daj tej firmie własny obszar roboczy i umieść tam jej klucz agenta (w RealTimeX, Ustawienia → Sekrety [Settings → Secrets]).',
    'agentAccess.short.workspace_required':
      'Bez obszaru roboczego (ta firma ma swój)',
    'agentAccess.short.workspace_mismatch': 'Z innego obszaru roboczego',
    'agentAccess.short.workspace_has_company':
      'Z obszaru roboczego innej firmy',
    'agentAccess.count.one': '{count} odrzucone wywołanie od {first}.',
    'agentAccess.count.few': '{count} odrzucone wywołania od {first}.',
    'agentAccess.count.many': '{count} odrzuconych wywołań od {first}.',
    'agentAccess.count.other': '{count} odrzuconego wywołania od {first}.',
    'agentAccess.do.connect': 'Połącz swojego agenta',
    'agentAccess.do.connectAll': 'Połącz swoich agentów',
    'agentAccess.do.companies': 'Otwórz Firmy',
    'agentAccess.askOwner':
      'Tylko właściciel instalacji może wymienić lub odłączyć klucz agenta tej firmy: poproś go o to na stronie Firmy, a potem odrzuć ten alert.',
    'agentAccess.askOwnerHasCompany':
      'Jeśli wolisz, by właściciel połączył firmę z nowym obszarem roboczym, poproś go o to na stronie Firmy.',
    'agentAccess.dismiss': 'Odrzuć alert',
    'agentAccess.reason.approver_key_connected':
      'Twój agent wysyła teraz swój klucz agenta. Wymień swój klucz zatwierdzającego: każdy, kto ma stary, może zatwierdzać. Potem odrzuć ten alert.',
    'agentAccess.dismissReplace':
      'Odrzuć go dopiero, gdy wymienisz swój klucz zatwierdzającego.',
    'agentAccess.askOwnerKey.alert': 'Twój agent wysłał o {at} twój klucz zatwierdzającego. Pacioli go tu odrzucił, ale każdy, kto ma ten klucz, może zatwierdzać. Usuń go z agenta i daj agentowi jego klucz agenta. Potem poproś właściciela instalacji o nowy klucz zatwierdzającego (tworzy go po zalogowaniu do głównej firmy) i odrzuć ten alert.',
    'agentAccess.askOwnerKey.connected': 'Twój agent wysyła teraz swój klucz agenta. Poproś właściciela instalacji o nowy klucz zatwierdzającego: każdy, kto ma stary, może zatwierdzać. Potem odrzuć ten alert.',
    'agentAccess.askOwnerKey.dismiss': 'Odrzuć go dopiero, gdy właściciel instalacji da ci nowy klucz zatwierdzającego.',
    'agentAccess.closedByNewKey': 'Zamknięte: po tym Pacioli utworzył nowy klucz zatwierdzającego, więc wysłany tu klucz już nie działa.',
    'agentAccess.dismissWorkspace':
      'Odrzuć go dopiero, gdy klucz agenta tej firmy będzie tylko w jej własnym obszarze roboczym.',
    'agentAccess.dismissTitle': 'Odrzucić ten alert?',
    'agentAccess.dismissWhat':
      'Zniknie ze strony głównej, dopóki agent nie zostanie znowu odrzucony. Odrzucone wywołania zostają na liście w Aktywności agenta.',
    'agentAccess.details': 'Szczegóły',
    'agentAccess.howReplace': 'Jak go wymienić',
    'agentAccess.refusedTitle': 'Odrzucone, zanim dotarły do ksiąg',
    'agentAccess.refusedIntro':
      'Wywołania, które Pacioli odrzucił, bo klucza agenta brakowało, był błędny albo przyszedł z niewłaściwego obszaru roboczego. Nic nie zostało przygotowane.',
    'agentAccess.col.what': 'Co się stało',
    'agentAccess.col.times': 'Razy',
    'agentKey.title': 'Połącz swojego agenta',
    'agentKey.intro':
      'Twój agent przygotowuje księgi firmy {name} własnym kluczem, kluczem agenta. Z nim agent niczego nie zatwierdzi. Nigdy nie dawaj mu swojego klucza zatwierdzającego.',
    'agentKey.inUse': 'Twój agent ostatnio wysłał swój klucz o {at}.',
    'agentKey.notSeen':
      'Pacioli jeszcze nie widział, by twój agent wysłał swój klucz.',
    'agentKey.connected': 'Połączono: twój agent wysłał swój klucz o {at}.',
    'agentKey.connectedReplace':
      'Połączono: twój agent wysłał swój klucz o {at}. Teraz wymień swój klucz zatwierdzającego.',
    'agentKey.connectedAskOwner': 'Połączono: twój agent wysłał swój klucz o {at}. Teraz poproś właściciela instalacji o nowy klucz zatwierdzającego.',
    'agentKey.key': 'Klucz agenta',
    'agentKey.keyWhat':
      'Pokaż go, aby skopiować go dla swojego agenta. Każde pokazanie jest zapisywane, z twoim imieniem i powodem.',
    'agentKey.show': 'Pokaż klucz agenta',
    'agentKey.hide': 'Ukryj go',
    'agentKey.shownAgain':
      'Pokazany teraz, tylko na tej stronie. Możesz go tu pokazać ponownie; każde pokazanie jest zapisywane.',
    'agentKey.where': 'Gdzie go umieścić',
    'agentKey.where.own':
      'Twój własny agent wysyła go z każdym wywołaniem, w tym nagłówku:',
    'agentKey.where.realtimex':
      'W RealTimeX: trzymaj go w sekretach RealTimeX i podaj agentowi nazwę tej pozycji.',
    'agentKey.where.fileQ': 'Gdzie jest na tym komputerze?',
    'agentKey.where.file':
      'W pliku agent.token, w folderze danych Pacioli, obok approver.token.',
    'agentKey.never':
      'Nigdy nie wklejaj klucza do czatu i nigdy nie dawaj agentowi swojego klucza zatwierdzającego.',
    'agentKey.confirm.title': 'Pokazać klucz agenta?',
    'agentKey.confirm.what':
      'Pojawi się tylko na tej stronie. Kto go ma, przygotowuje dokumenty dla {name}, ale nie zatwierdza. Pokazanie jest zapisywane z twoim imieniem i powodem, nigdy z kluczem.',
    'agentKey.confirm.send': 'Pokaż go',
    'cashiers.agent.willNeed':
      'To pierwszy kasjer: gdy już będzie, twój agent potrzebuje własnego klucza także na tym komputerze. Połączysz go w następnym kroku.',
    'cashiers.agent.keyInUse':
      'Twój agent już wysyła swój klucz: dla niego nic się nie zmienia.',
    'cashiers.agent.stepTitle': 'Dalej: połącz swojego agenta',
    'cashiers.agent.now':
      'Od teraz twój agent potrzebuje klucza agenta tej firmy także na tym komputerze. Bez niego jego wywołania są odrzucane.',
    'companies.agentKey': 'Pokaż klucz agenta',
    'companies.revealedAgent': 'Klucz agenta firmy {name}',
    'companies.act.title.agentKey': 'Pokaż klucz agenta firmy {name}',
    'companies.act.what.agentKey':
      'Klucz agenta pojawi się tylko na tej stronie, abyś dał go agentowi firmy {name}. Z nim agent przygotowuje dokumenty, ale nie zatwierdza. Możesz go pokazać ponownie; każde pokazanie jest zapisywane.',
    'companies.act.send.agentKey': 'Pokaż go',
    'companies.col.workspace': 'Obszar roboczy RealTimeX',
    'companies.workspace.sinceFirstCall':
      'Połączona {at}, przez pierwsze wywołanie jej agenta, które go podało',
    'companies.workspace.sinceOwner': 'Połączona {at}, przez Ciebie',
    'companies.workspace.none':
      'Jeszcze niepołączona: połączy ją pierwsze wywołanie jej agenta, które poda obszar roboczy. Skill Pacioli podaje obszar, z którego wywołuje.',
    'companies.workspace.how':
      'Klucz agenta każdej firmy działa z jednego obszaru roboczego RealTimeX: tego, z którym ją połączysz, albo tego, który poda pierwsze wywołanie jej agenta (skill Pacioli podaje obszar, z którego wywołuje). Wywołanie bez obszaru roboczego niczego nie łączy. Obszar roboczy prowadzi księgi jednej firmy.',
    'companies.workspace.oneCompany':
      'Przy jednej firmie i bez kasjerów Pacioli odpowiada na wywołania na tym komputerze bez żadnego klucza, więc połączenie nikogo nie zatrzymuje, dopóki nie dodasz firmy albo kasjera.',
    'companies.workspace.refused.workspace_mismatch':
      'Jej klucz agenta przyszedł z innego obszaru roboczego, ostatnio {at}.',
    'companies.workspace.refused.workspace_has_company':
      'Jej klucz agenta przyszedł z obszaru roboczego, który prowadzi księgi innej firmy, ostatnio {at}.',
    'companies.workspace.refused.workspace_required':
      'Jej klucz agenta przyszedł bez podania obszaru roboczego, ostatnio {at}.',
    'companies.workspace.slug': 'Slug obszaru roboczego',
    'companies.workspace.slugHelp':
      'Jego identyfikator w RealTimeX: litery, cyfry, kropki, myślniki lub podkreślenia, najwyżej 100 znaków. Obszar roboczy utworzony z szablonu Pacioli podaje go w BOOKS.md; w innym przypadku zapytaj agenta w tym obszarze o jego slug.',
    'companies.workspace.slugRequired': 'Podaj slug obszaru roboczego.',
    'companies.replaceKey': 'Wymień klucz agenta',
    'companies.unlink': 'Odłącz',
    'companies.link': 'Połącz z obszarem roboczym',
    'companies.act.title.replaceKey': 'Wymień klucz agenta firmy {name}',
    'companies.act.what.replaceKey':
      '{name} dostaje nowy klucz agenta, pokazany teraz; możesz go tu pokazać ponownie, a każde pokazanie jest zapisywane. Stary klucz jest odrzucany od następnego wywołania, gdziekolwiek jest. Połączenie z obszarem roboczym zostaje. Zapisane w Twoim dzienniku.',
    'companies.act.what.replaceKeyUnlinked':
      '{name} dostaje nowy klucz agenta, pokazany teraz; możesz go tu pokazać ponownie, a każde pokazanie jest zapisywane. Stary klucz jest odrzucany od następnego wywołania, gdziekolwiek jest. Firma nie jest jeszcze połączona z żadnym obszarem roboczym. Zapisane w Twoim dzienniku.',
    'companies.act.then.replaceKey':
      'Potem wstaw nowy klucz do sekretu obszaru roboczego {slug} w RealTimeX (Ustawienia → Sekrety [Settings → Secrets]) w miejsce starego.',
    'companies.act.then.replaceKeyUnlinked':
      'Potem wstaw nowy klucz do sekretu obszaru roboczego jej agenta w RealTimeX (Ustawienia → Sekrety [Settings → Secrets]) w miejsce starego.',
    'companies.act.send.replaceKey': 'Wymień go',
    'companies.act.title.unlink': 'Odłącz {name} od {slug}',
    'companies.act.what.unlink':
      '{name} nie jest już połączona z obszarem roboczym {slug} i dostaje nowy klucz agenta, więc stary obszar przestaje działać. Nowy klucz jest pokazany teraz; możesz go tu pokazać ponownie, a każde pokazanie jest zapisywane. Zapisane w Twoim dzienniku.',
    'companies.act.then.unlink':
      'Potem wstaw nowy klucz do sekretu obszaru roboczego, który od teraz prowadzi księgi firmy {name} (RealTimeX, Ustawienia → Sekrety [Settings → Secrets]), i usuń sekret starego obszaru.',
    'companies.act.send.unlink': 'Odłącz',
    'companies.act.title.link': 'Połącz {name} z obszarem roboczym',
    'companies.act.what.link':
      'Klucz agenta firmy {name} będzie działał tylko z tego obszaru roboczego, jeszcze zanim jej agent wyśle pierwsze wywołanie, które go poda. Klucz się nie zmienia. Zapisane w Twoim dzienniku.',
    'companies.act.send.link': 'Połącz',
    'companies.done.linked':
      '{name} jest połączona z obszarem roboczym {slug}.',
    'companies.done.unlinked':
      '{name} jest odłączona od obszaru roboczego {slug}. Jej nowy klucz agenta jest poniżej.',
    'companies.done.unlinkedKeyKept':
      '{name} jest odłączona od obszaru roboczego {slug}, ale jej klucz agenta jest ustawiony w PACIOLI_AGENT_TOOL_TOKEN tam, gdzie uruchamia się Pacioli, więc został zachowany: następne wywołanie z tego obszaru połączy ją znowu. Połącz teraz nowy obszar. Potem ustaw nowy klucz w PACIOLI_AGENT_TOOL_TOKEN, uruchom Pacioli ponownie i wstaw ten klucz do sekretu nowego obszaru.',
    'companies.done.unlinkStillLinked':
      'Klucz agenta firmy {name} został wymieniony (jest poniżej), ale Pacioli nie mogło usunąć połączenia, więc wciąż jest połączona z obszarem roboczym {slug}. Wstaw nowy klucz do sekretu tego obszaru albo spróbuj Odłącz jeszcze raz.',
    'companies.replaced.putIn':
      'Wstaw go do sekretu obszaru roboczego {slug} w RealTimeX (Ustawienia → Sekrety [Settings → Secrets]): element Login {item}, w polu API key / Token, w miejsce starego klucza, który już nie działa.',
    'companies.replaced.putInNew':
      'Wstaw go do sekretu obszaru roboczego, który będzie prowadził księgi tej firmy (RealTimeX, Ustawienia → Sekrety [Settings → Secrets]): element Login {item}, klucz w polu API key / Token, ograniczony do tego obszaru. Stary klucz już nie działa.',
    'companies.workspace.refusedCount.one': '({count} odrzucone wywołanie)',
    'companies.workspace.refusedCount.few': '({count} odrzucone wywołania)',
    'companies.workspace.refusedCount.many': '({count} odrzuconych wywołań)',
    'companies.workspace.refusedCount.other': '({count} odrzuconego wywołania)',
    'companies.workspace.refusedSince.one':
      '({count} odrzucone wywołanie od {since})',
    'companies.workspace.refusedSince.few':
      '({count} odrzucone wywołania od {since})',
    'companies.workspace.refusedSince.many':
      '({count} odrzuconych wywołań od {since})',
    'companies.workspace.refusedSince.other':
      '({count} odrzuconego wywołania od {since})',
    'companies.workspace.refusedBefore.owner':
      'Przed połączeniem przez Ciebie:',
    'companies.workspace.refusedBefore.first_call': 'Przed połączeniem:',
    // tools r125 (follow-up S4 1): a tie's other refusals, after its line.
    'companies.workspace.refusedEarlier': 'Wcześniej:',
    'companies.workspace.contest':
      'Niepołączona: ta firma i {others} mają ustawiony obszar roboczy {slug} z tej samej chwili (często to skopiowany folder firmy), więc Pacioli nie łączy żadnej i odrzuca wywołania z tego obszaru. Połącz firmę, która prowadzi tam księgi; druga potrzebuje własnego obszaru roboczego.',
    'agentAccess.other.refused':
      'Agent firmy {name} został odrzucony z powodu obszaru roboczego.',
    // lead r113 (Product/UX's P4 look: S3, S4-1, S4-2, S4-3).
    'agentAccess.other.contest':
      '{names} mają ustawiony ten sam obszar roboczy, {slug}, więc żadna z nich nie jest połączona.',
    'agentAccess.other.refusedBefore':
      'Agent firmy {name} został odrzucony z powodu obszaru roboczego, zanim ją połączono.',
    'agentAccess.reason.workspace_tied':
      'Klucz agenta tej firmy przyszedł o {at} z obszaru roboczego RealTimeX, który mają ustawiony dwie tutejsze firmy, więc Pacioli go odrzucił, dopóki właściciel nie połączy jednej z nich.',
    'agentAccess.askOwnerTied': 'Poproś właściciela na stronie Firmy.',
    // tools r116 (Product/UX on 99fbc137: the new S3, S4-2, S4-3).
    'agentAccess.reason.workspace_tied_settled':
      'Klucz agenta tej firmy przyszedł o {at} z obszaru roboczego RealTimeX, który miały ustawiony dwie tutejsze firmy, więc Pacioli go odrzucił. Od {linkedAt} ta firma jest połączona z tym obszarem jako jedyna firma, która ma go jeszcze ustawiony. Jeśli jej agent już działa, odrzuć ten alert.',
    'agentAccess.other.contestTwo':
      '{names} mają ustawiony ten sam obszar roboczy, {slug}, więc żadna z nich nie jest połączona.',
    // tools r116 (lead r116 (2)): a row's actions in one disclosure.
    'companies.actions': 'Działania',
    'companies.actionsFor': 'Działania: {name}',
    'companies.workspace.contestRefusedOnce':
      '(1 odrzucone wywołanie z niego, {since})',
    'agentAccess.short.workspace_tied':
      'Z obszaru roboczego, który mają ustawiony dwie firmy',
    'companies.workspace.refused.workspace_tied':
      'Jej klucz agenta przyszedł z obszaru roboczego, który mają ustawiony dwie firmy, ostatnio {at}.',
    'companies.workspace.contestRefused.one':
      '({count} odrzucone wywołanie z niego, {since})',
    'companies.workspace.contestRefused.few':
      '({count} odrzucone wywołania z niego od {since})',
    'companies.workspace.contestRefused.many':
      '({count} odrzuconych wywołań z niego od {since})',
    'companies.workspace.contestRefused.other':
      '({count} odrzuconego wywołania z niego od {since})',
    'companies.workspace.sinceSettled.owner':
      'Połączona {at}, przez Ciebie, jako jedyna firma, która ma jeszcze ustawiony ten obszar',
    'companies.workspace.sinceSettled.first_call':
      'Połączona {at}, jako jedyna firma, która ma jeszcze ustawiony ten obszar, gdy agent drugiej firmy wywołał z innego obszaru',
    // tools r124 (lead r122 S3): a tie of two ended by an archive.
    'companies.act.what.archiveTied':
      'Wtedy {other} zostanie połączona z obszarem roboczym {slug} jako jedyna firma, która ma go jeszcze ustawiony.',
    'companies.workspace.sinceSettled.archive':
      'Połączona {at}, jako jedyna firma, która ma jeszcze ustawiony ten obszar, po zarchiwizowaniu firmy {other}',
    'companies.workspace.sinceSettled.archiveUnnamed':
      'Połączona {at}, jako jedyna firma, która ma jeszcze ustawiony ten obszar, po zarchiwizowaniu drugiej firmy',
    'companies.act.what.linkTied':
      '{name} i {others} mają ustawiony obszar roboczy {slug}. Jeśli połączysz {name} z {slug}, {others} będzie potrzebować własnego obszaru roboczego. Jeśli połączysz ją z innym obszarem, {others} zostanie połączona z {slug} jako jedyna firma, która ma go jeszcze ustawiony.',
    'companies.done.linkSettled':
      '{name} jest teraz połączona z obszarem roboczym {slug} jako jedyna firma, która ma go jeszcze ustawiony.',
    'companies.refused.workspaceContested':
      'Ten obszar roboczy mają ustawiony dwie inne firmy: połącz z nim jedną z nich albo daj tej firmie inny obszar.',
    'companies.agents.before':
      'To twoja pierwsza kolejna firma: od tej chwili każdy agent potrzebuje klucza swojej firmy, także agent firmy głównej. Połączysz ich w następnym kroku.',
    'companies.agents.stepTitle': 'Połącz swoich agentów',
    'companies.agents.now':
      'Masz teraz kilka firm, więc każdy agent potrzebuje klucza swojej firmy, także agent firmy głównej. Bez niego jego wywołania są odrzucane.',
    'companies.agents.showMain': 'Pokaż klucz agenta firmy głównej',
    'companies.agents.done': 'Gotowe',
    // Task 70 (#70 S2-1): the approvals inbox.
    'inbox.tab.waiting': 'Czekają na Ciebie',
    'inbox.tab.waitingCount': 'Czekają na Ciebie ({count})',
    'inbox.tab.decided': 'Rozstrzygnięte',
    'inbox.filter.label': 'Pokaż',
    'inbox.filter.all': 'Wszystkie rozstrzygnięte',
    'inbox.reviewOldest': 'Sprawdź najstarszy wniosek',
    'inbox.loadError':
      'Nie udało się wczytać zatwierdzeń. Nic nie zostało rozstrzygnięte ani zaksięgowane.',
    'inbox.retry': 'Spróbuj ponownie',
    'inbox.empty.waiting': 'Wszystko załatwione.',
    'inbox.empty.waitingAction': 'Nic z tym działaniem nie czeka na Ciebie.',
    'inbox.empty.decided': 'Nic jeszcze nie zostało rozstrzygnięte.',
    'inbox.empty.decidedFilter':
      'Nic rozstrzygniętego nie pasuje do tego filtra.',
    'inbox.toDecided': 'Zobacz rozstrzygnięte',
    'inbox.partiesMore': '{first} i jeszcze {count}',
    'inbox.askedAt': 'Wniosek z {when}',
    // Task 70 v2 (Product/UX S2 on v1): the decision, then who made it.
    'inbox.approvedBy': 'Zatwierdzone przez: {name}',
    'inbox.rejectedBy': 'Odrzucone przez: {name}',
    'inbox.approvedByDelegate': 'Zatwierdzone przez pełnomocnika',
    'inbox.rejectedByDelegate': 'Odrzucone przez pełnomocnika',
    'inbox.replacedBy': 'ponowiony jako {id}',
    'inbox.new': 'Utwórz',
    'inbox.changedSingle':
      'Ten dokument zmienił się od wniosku. Zatwierdzenie zostanie odrzucone; poproś agenta o nowy wniosek.',
    'inbox.atTill': 'przy kasie',
    'inbox.daysAgo.one': '{count} dzień temu',
    'inbox.daysAgo.few': '{count} dni temu',
    'inbox.daysAgo.many': '{count} dni temu',
    'inbox.daysAgo.other': '{count} dnia temu',
    'inbox.posted': 'Zaksięgowano {posted} z {documents}',
    'inbox.agentNote': 'Agent:',
    'inbox.tillSession': 'Zamknięcie zmiany',
    'inbox.pager.waiting.one': '{count} wniosek czeka',
    'inbox.pager.waiting.few': '{count} wnioski czekają',
    'inbox.pager.waiting.many': '{count} wniosków czeka',
    'inbox.pager.waiting.other': '{count} wniosku czeka',
    'inbox.pager.decided.one': '{count} wniosek rozstrzygnięty',
    'inbox.pager.decided.few': '{count} wnioski rozstrzygnięte',
    'inbox.pager.decided.many': '{count} wniosków rozstrzygniętych',
    'inbox.pager.decided.other': '{count} wniosku rozstrzygniętego',
    'inbox.n.SalesInvoice.one': '{count} faktura sprzedaży',
    'inbox.n.SalesInvoice.few': '{count} faktury sprzedaży',
    'inbox.n.SalesInvoice.many': '{count} faktur sprzedaży',
    'inbox.n.SalesInvoice.other': '{count} faktury sprzedaży',
    'inbox.n.SalesInvoice.return.one': '{count} faktura korygująca sprzedaży',
    'inbox.n.SalesInvoice.return.few': '{count} faktury korygujące sprzedaży',
    'inbox.n.SalesInvoice.return.many': '{count} faktur korygujących sprzedaży',
    'inbox.n.SalesInvoice.return.other':
      '{count} faktury korygującej sprzedaży',
    'inbox.n.PurchaseInvoice.one': '{count} faktura zakupu',
    'inbox.n.PurchaseInvoice.few': '{count} faktury zakupu',
    'inbox.n.PurchaseInvoice.many': '{count} faktur zakupu',
    'inbox.n.PurchaseInvoice.other': '{count} faktury zakupu',
    'inbox.n.PurchaseInvoice.return.one': '{count} faktura korygująca zakupu',
    'inbox.n.PurchaseInvoice.return.few': '{count} faktury korygujące zakupu',
    'inbox.n.PurchaseInvoice.return.many': '{count} faktur korygujących zakupu',
    'inbox.n.PurchaseInvoice.return.other':
      '{count} faktury korygującej zakupu',
    'inbox.n.Payment.one': '{count} płatność',
    'inbox.n.Payment.few': '{count} płatności',
    'inbox.n.Payment.many': '{count} płatności',
    'inbox.n.Payment.other': '{count} płatności',
    'inbox.n.Payment.Receive.one': '{count} płatność przychodząca',
    'inbox.n.Payment.Receive.few': '{count} płatności przychodzące',
    'inbox.n.Payment.Receive.many': '{count} płatności przychodzących',
    'inbox.n.Payment.Receive.other': '{count} płatności przychodzącej',
    'inbox.n.Payment.Pay.one': '{count} płatność wychodząca',
    'inbox.n.Payment.Pay.few': '{count} płatności wychodzące',
    'inbox.n.Payment.Pay.many': '{count} płatności wychodzących',
    'inbox.n.Payment.Pay.other': '{count} płatności wychodzącej',
    'inbox.n.JournalEntry.one': '{count} polecenie księgowania',
    'inbox.n.JournalEntry.few': '{count} polecenia księgowania',
    'inbox.n.JournalEntry.many': '{count} poleceń księgowania',
    'inbox.n.JournalEntry.other': '{count} polecenia księgowania',
    'inbox.n.Shipment.one': '{count} wydanie zewnętrzne (WZ)',
    'inbox.n.Shipment.few': '{count} wydania zewnętrzne (WZ)',
    'inbox.n.Shipment.many': '{count} wydań zewnętrznych (WZ)',
    'inbox.n.Shipment.other': '{count} wydania zewnętrznego (WZ)',
    'inbox.n.Shipment.return.one': '{count} zwrot od odbiorcy',
    'inbox.n.Shipment.return.few': '{count} zwroty od odbiorców',
    'inbox.n.Shipment.return.many': '{count} zwrotów od odbiorców',
    'inbox.n.Shipment.return.other': '{count} zwrotu od odbiorcy',
    'inbox.n.PurchaseReceipt.one': '{count} przyjęcie zewnętrzne (PZ)',
    'inbox.n.PurchaseReceipt.few': '{count} przyjęcia zewnętrzne (PZ)',
    'inbox.n.PurchaseReceipt.many': '{count} przyjęć zewnętrznych (PZ)',
    'inbox.n.PurchaseReceipt.other': '{count} przyjęcia zewnętrznego (PZ)',
    'inbox.n.PurchaseReceipt.return.one': '{count} zwrot do dostawcy',
    'inbox.n.PurchaseReceipt.return.few': '{count} zwroty do dostawców',
    'inbox.n.PurchaseReceipt.return.many': '{count} zwrotów do dostawców',
    'inbox.n.PurchaseReceipt.return.other': '{count} zwrotu do dostawcy',
    'inbox.n.StockMovement.one': '{count} dokument magazynowy',
    'inbox.n.StockMovement.few': '{count} dokumenty magazynowe',
    'inbox.n.StockMovement.many': '{count} dokumentów magazynowych',
    'inbox.n.StockMovement.other': '{count} dokumentu magazynowego',
    // #84 P2: times in the company's zone (zone.ts, format.ts when/zoned).
    'time.zoned': '{time} ({zone})',
    'time.heading': '{heading} ({zone})',
    'settings.zone.title': 'Strefa czasowa',
    'settings.zone.what':
      'Godziny na stronach tej firmy (zatwierdzenia, historia, kasa, alerty) są pokazywane w tej strefie, niezależnie od strefy przeglądarki. Daty księgowania i terminy płatności to daty kalendarzowe: nie zmieniają się. Agenci nie mogą tego zmienić.',
    'settings.zone.source.set': 'Wybrana dla tej firmy.',
    'settings.zone.source.country': 'Strefa czasowa kraju firmy.',
    'settings.zone.source.fallback':
      'UTC, dopóki nie wybierzesz strefy: kraj firmy ma kilka stref czasowych albo żadnej.',
    'settings.zone.field': 'Strefa czasowa (nazwa IANA)',
    'settings.zone.help':
      'Nazwa miejsca, np. Europe/Warsaw lub America/New_York; lista podpowiada nazwy.',
    'settings.zone.set': 'Użyj tej strefy',
    'settings.zone.useCountry': 'Użyj strefy kraju',
    'settings.zone.badName': 'Podaj strefę czasową, np. Europe/Warsaw.',
    'settings.zone.confirmSet': 'Pokazywać godziny tej firmy w strefie {zone}?',
    'settings.zone.confirmCountry': 'Wrócić do strefy czasowej kraju?',
    'settings.zone.confirmWhat':
      'Od teraz każda godzina na stronach tej firmy jest pokazywana w tej strefie, dla każdego, kto się do niej loguje. Zapisane godziny i daty kalendarzowe się nie zmieniają.',
    'settings.zone.changed':
      'Godziny są teraz pokazywane w strefie {zone}. Zapisano jako {id}.',
    'settings.zone.change': 'Strefa czasowa: {from} → {to}',
    'settings.zone.fromCountry': '{zone}, strefa kraju',
    'settings.zone.fallbackWords': 'UTC (nie wybrano)',
    // ui r135 (Product/UX S3s, S4s on #84 P2).
    'settings.zone.source.fallbackSeveral':
      'UTC, dopóki nie wybierzesz strefy: kraj firmy, {country}, ma kilka stref czasowych.',
    'settings.zone.source.fallbackNone':
      'UTC, dopóki nie wybierzesz strefy: kraj firmy, {country}, nie ma jednej strefy czasowej.',
    'settings.zone.backToUtc': 'Wróć do UTC',
    'settings.zone.confirmUtc': 'Znowu pokazywać godziny tej firmy w UTC?',
    'settings.zone.confirmUtcWhat':
      'Kraj firmy, {country}, nie ma jednej strefy czasowej, więc godziny są w UTC, dopóki jej nie wybierzesz.',
    'settings.zone.useComputer': 'Użyj strefy {zone}, strefy tego komputera',
    // ui r136 (Product/UX S3 1, S4 1): a name checked before the confirmation; a country with several zones.
    'settings.zone.confirmUtcWhatSeveral':
      'Kraj firmy, {country}, ma kilka stref czasowych, więc godziny są w UTC, dopóki nie wybierzesz jednej.',
    'setup.timeZoneAskSeveral':
      'Kraj firmy, {country}, ma kilka stref czasowych. Wybierz strefę firmy (opcjonalnie): bez niej godziny są pokazywane w UTC, dopóki nie wybierzesz jej w Ustawieniach.',
    'zone.unknown':
      'Pacioli nie zna strefy czasowej „{name}”. Wpisz miasto, od którego strefa ma nazwę (Warszawa, Nowy Jork), albo wybierz ją z listy.',
    'zone.offset':
      '„{name}” to przesunięcie, nie miejsce. Wpisz miasto, od którego strefa ma nazwę (Warszawa, Nowy Jork), albo wybierz ją z listy.',
    'zone.est':
      '„{name}” to czas Panamy przez cały rok, bez czasu letniego, a nie czas wschodni USA. Dla czasu wschodniego USA wpisz Nowy Jork (America/New_York).',
    'zone.mst':
      '„{name}” to czas Phoenix przez cały rok, bez czasu letniego, a nie czas górski USA. Dla czasu górskiego USA wpisz Denver (America/Denver).',
    'home.zone.fallbackSeveral':
      'Godziny na tych stronach są w UTC, dopóki nie wybierzesz strefy czasowej firmy: kraj firmy, {country}, ma kilka stref czasowych.',
    'home.zone.fallbackNone':
      'Godziny na tych stronach są w UTC, dopóki nie wybierzesz strefy czasowej firmy: kraj firmy, {country}, nie ma jednej strefy czasowej.',
    // ui r135 (S4 7): the log's other actions, in words.
    'settings.log.action.withdraw_shareholding': "Wycofano udziały",
    'settings.log.action.withdraw_partner_shares': "Wycofano udziały wspólników",
    'settings.log.action.name_distribution_entry': "Wskazano zapis podziału dochodu: {name}",
    'settings.log.action.withdraw_distribution_entry': "Wycofano zapis podziału dochodu: {name}",
    'settings.log.action.mark_cooperative_purposes': "Zapisano cel pozycji: {name}",
    'settings.log.action.withdraw_cooperative_purpose': "Wycofano cel pozycji: {name}",
    'settings.log.action.record_member_agreement': "Zapisano pisemną umowę członka: {name}",
    'settings.log.action.record_no_member_agreement': "Zapisano, że z członkiem nie ma nic na piśmie: {name}",
    'settings.log.action.withdraw_member_agreement': "Wycofano zapis o pisemnej umowie członka: {name}",
    'settings.log.action.state_cooperative_year': "Zapisano ustalenia do podziału dochodu roku: {name}",
    'settings.log.action.withdraw_cooperative_year': "Wycofano ustalenia do podziału dochodu roku: {name}",
    'settings.log.action.withdraw_cooperative_member': "Wycofano członka spółdzielni: {name}",
    'settings.log.action.withdraw_cooperative_charter': "Wycofano zasady statutu",
    'settings.log.action.set_tax_depreciation': "Ustawiono amortyzację podatkową",
    'settings.log.action.set_shareholding': "Ustawiono udziały",
    'settings.log.action.set_sg_cit_choices': "Ustawiono listy kont do formularza C-S",
    'settings.log.action.set_schedule_c_choices': "Ustawiono odpowiedzi do Schedule C",
    'settings.log.action.set_received_1099': "Ustawiono otrzymane formularze 1099",
    'settings.log.action.set_party_1099': "Ustawiono raportowanie 1099: {name}",
    'settings.log.action.set_partnership_allocation': "Ustawiono podział roku",
    'settings.log.action.set_partner_shares': "Ustawiono udziały wspólników",
    'settings.log.action.set_owner_approver_name': "Ustawiono nazwisko właściciela",
    'settings.log.action.set_micro_business_kinds': "Ustawiono rodzaje działalności",
    'settings.log.action.set_late_fee_rule': "Ustawiono zasadę opłat za zwłokę",
    'settings.log.action.set_landlord_year': "Ustawiono rok najmu",
    'settings.log.action.set_investment_valuation': "Ustawiono wycenę inwestycji",
    'settings.log.action.set_household_tax_status': "Ustawiono status podatkowy gospodarstwa",
    'settings.log.action.correct_household_tax_status': "Poprawiono status podatkowy gospodarstwa",
    'settings.log.action.set_household_tax_setup': "Zapisano ustawienia podatkowe gospodarstwa",
    'settings.log.action.set_household_vat_cut': "Ustawiono przychód z obniżonym VAT",
    'settings.log.action.answer_household_owner_money': "Odpowiedziano o pieniądzach właściciela",
    'settings.log.action.set_form_990pf_figure': "Ustawiono kwotę do formularza 990-PF",
    'settings.log.action.set_form_1120h_count': "Ustawiono liczbę do formularza 1120-H",
    'settings.log.action.set_fct_choices': "Ustawiono wybory podatku wykonawców zagranicznych",
    'settings.log.action.set_party_foreign_contractor': "Ustawiono warunki wykonawcy zagranicznego: {name}",
    'settings.log.action.set_fct_tax_for_payment': "Powiązano podatek wykonawcy z płatnością",
    'settings.log.action.set_fct_declare_by_month': "Ustawiono sposób deklarowania",
    'settings.log.action.set_einvoice_settings': "Zapisano ustawienia e-faktur",
    'settings.log.action.einvoice_retry': "Ponownie wysłano e-fakturę",
    'settings.log.action.set_covenants': "Ustawiono kowenanty",
    'settings.log.action.set_cooperative_charter': "Ustawiono zasady statutu",
    'settings.log.action.record_cooperative_member': "Zapisano członka spółdzielni: {name}",
    'settings.log.action.set_cit_return_choices': "Ustawiono wybory do zeznania CIT",
    'settings.log.action.set_association_kind': "Ustawiono rodzaj stowarzyszenia",
    'settings.log.action.set_annual_filing': "Ustawiono roczne zgłoszenie",
    'settings.log.action.set_agent_drafts_for': "Ustawiono, dla kogo pracuje agent",
    'settings.log.action.make_budget_official': "Budżet ustanowiono oficjalnym: {name}",
    'settings.log.action.credential_create': "Utworzono logowanie: {name}",
    'settings.log.action.credential_revoke': "Cofnięto logowanie: {name}",
    'settings.log.action.set_vnd_statement_rates': "Ustawiono kursy do sprawozdań w VND",
    'settings.log.action.record_vnd_rates': "Zapisano kursy VND",
    'settings.log.action.set_related_party': "Ustawiono podmiot powiązany: {name}",
    'settings.log.action.correct_party_gst_registration_number': "Poprawiono numer GST: {name}",
    'settings.log.action.set_s_corp_opening_aaa': "Ustawiono AAA na początek roku",
    'settings.log.action.set_shareholder_payroll_code': "Ustawiono kod płacowy: {name}",
    'settings.log.action.add_equity_group': 'Dodano grupę Kapitał własny: {name}',
    'settings.log.action.answer_control_finding': 'Odpowiedziano na ustalenie kontroli',
    'settings.log.action.match_fixed_asset_entry': 'Dopasowano zapis do środka trwałego',
    'settings.log.action.unmatch_fixed_asset_entry': 'Cofnięto dopasowanie zapisu do środka trwałego',
    'settings.log.action.sign_off_control_findings': 'Zatwierdzono ustalenia kontroli',
    'settings.log.action.set_vat_cut_extensions':
      'Zapisano przedłużenie stawki VAT 8%',
    'settings.log.action.set_tax_filing_frequency': 'Ustawiono częstotliwość składania deklaracji podatkowych',
    'settings.log.action.set_cooperative_revenue_choice': 'Zapisano wybory dotyczące podatku dochodowego spółdzielni od przychodów',
    'settings.log.action.cashier_create': 'Dodano kasjera: {name}',
    'settings.log.action.cashier_revoke': 'Odwołano kasjera: {name}',
    'settings.log.action.agent_refusals_dismissed':
      'Ukryto odrzucone wywołania agenta',
    'settings.log.action.agent_token_shown': 'Pokazano klucz agenta',
    'settings.log.action.agent_token_replaced': 'Wymieniono klucz agenta: {id}',
    'settings.log.action.company_create': 'Utworzono firmę: {id}',
    'settings.log.action.company_archive': 'Zarchiwizowano firmę: {id}',
    'settings.log.action.company_unarchive': 'Przywrócono firmę: {id}',
    'settings.log.action.company_rename': 'Zmieniono nazwę firmy: {id}',
    'settings.log.action.company_token_shown':
      'Pokazano klucz zatwierdzającego: {id}',
    'settings.log.action.workspace_bound': 'Połączono obszar roboczy: {id}',
    'settings.log.action.workspace_unbound': 'Odłączono obszar roboczy: {id}',
    'settings.log.action.decide_cancel': 'Zdecydowano o anulowaniu: {name}',
    'home.zone.fallback':
      'Godziny na tych stronach są w UTC, dopóki nie wybierzesz strefy czasowej firmy (jej kraj ma kilka stref albo żadnej).',
    'home.zone.pick': 'Wybierz strefę czasową',
    'setup.timeZone': 'Strefa czasowa',
    'setup.timeZoneCountry':
      '{zone}, strefa kraju. Możesz ją później zmienić w Ustawieniach.',
    'setup.timeZoneAsk':
      'Kraj firmy, {country}, nie ma jednej strefy czasowej. Wybierz strefę firmy (opcjonalnie): bez niej godziny są pokazywane w UTC, dopóki nie wybierzesz jej w Ustawieniach.',
    'setup.timeZoneNone': 'UTC, dopóki nie wybierzesz strefy w Ustawieniach',
    // A place's own name in this language; any other zone: its IANA name's last part.
    'zone.city.Asia/Ho_Chi_Minh': 'Ho Chi Minh',
    'zone.city.Asia/Saigon': 'Ho Chi Minh',
    'zone.city.Asia/Kolkata': 'Kalkuta',
    'zone.city.Asia/Calcutta': 'Kalkuta',
    'zone.city.Asia/Tokyo': 'Tokio',
    'zone.city.Asia/Shanghai': 'Szanghaj',
    'zone.city.Asia/Singapore': 'Singapur',
    'zone.city.Europe/Zurich': 'Zurych',
    'zone.city.Europe/Warsaw': 'Warszawa',
    'zone.city.Europe/London': 'Londyn',
    'zone.city.Europe/Paris': 'Paryż',
    'zone.city.America/New_York': 'Nowy Jork',
    'zone.city.America/Los_Angeles': 'Los Angeles',
    // #89: the US nonprofit pack (reportingPack "us-nonprofit"): t() reads
    // np.<key> first for a pack company (ui/src/lib/session.ts).
    'np.nav.profitAndLoss': 'Sprawozdanie z działalności',
    'np.nav.balanceSheet': 'Sytuacja finansowa',
    'np.pl.title': 'Sprawozdanie z działalności',
    'np.pl.netProfit': 'Zmiana aktywów netto',
    'np.bs.title': 'Sprawozdanie z sytuacji finansowej',
    'np.bs.balanced':
      'Bilansuje się: aktywa {assets} = zobowiązania i aktywa netto {both}.',
    'np.bs.unbalanced':
      'Nie bilansuje się: aktywa {assets}, zobowiązania i aktywa netto {both}.',
    'np.bs.equity': 'Aktywa netto',
    'np.bs.totalEquity': 'Aktywa netto razem',
    'np.bs.totalLiabilityAndEquity': 'Zobowiązania i aktywa netto razem',
    'np.bs.profitBroughtForward': 'Zmiana aktywów netto z lat ubiegłych',
    'np.bs.profitForPeriod': 'Zmiana aktywów netto w okresie',
    'np.chart.range':
      '{from} – {to}, w {currency}. Ze sprawozdania z działalności i ksiąg bankowych.',
    'np.chart.netByMonth': 'Zmiana aktywów netto w miesiącach',
    'np.chart.netHint': 'Nad linią: aktywa netto wzrosły. Pod linią: spadły.',
    'np.chart.net': 'Zmiana aktywów netto',
    'np.statement.openPl':
      '{amount}: sprawozdanie z działalności za tą kwotą, {column}',
    'np.pl.withClosingEntries':
      'Zapisy zamknięcia są tu uwzględnione, tak jak w sprawozdaniu z sytuacji finansowej.',
    'np.nav.changesInEquity': 'Zmiany w aktywach netto',
    'np.cf.method':
      'Metoda pośrednia: od zmiany aktywów netto, skorygowanej o pozycje niepieniężne, nadwyżki i niedobory, których przepływy wykazano w działalności inwestycyjnej lub finansowej, oraz środki obrotowe netto.',
    // Issue 239 round 4: the bridge tab and the drivers page.
    'np.bridge.tab.bridge': "Od aktywów netto do gotówki",
    'np.bridge.startDiffers': "Księgi zaczynają się w tym okresie, więc zmiana aktywów netto pochodzi tu z rachunku przepływów, {start}, bez tego, co wnosi bilans otwarcia; sprawozdanie z działalności pokazuje {pl}.",
    'np.why.subject.netProfit': "Zmiana aktywów netto",
    'np.cf.netProfit': 'Zmiana aktywów netto w okresie',
    'np.cf.line.disposalGainLoss':
      'Nadwyżka lub niedobór ze zbycia środków trwałych',
    'np.cf.line.otherEquity': 'Pozostałe zmiany aktywów netto',
    'np.cf.line.ownerContributions':
      'Zapisy bezpośrednio w aktywach netto: zwiększenia',
    'np.cf.line.distributions':
      'Zapisy bezpośrednio w aktywach netto: zmniejszenia',
    'np.cf.basis.accounts': 'Konta sytuacji finansowej i ich pozycje: {count}',
    'np.cf.source.equity': 'Konto aktywów netto',
    'np.cf.source.equityRoot': 'W aktywach netto',
    'np.ce.title': 'Zestawienie zmian w aktywach netto',
    'np.ce.col.capital': 'Wniesione aktywa netto',
    'np.ce.col.sharePremium': 'Pozostałe wniesione aktywa netto',
    'np.ce.col.otherEquity': 'Z ograniczeniami darczyńców',
    'np.ce.col.retainedEarnings': 'Bez ograniczeń darczyńców',
    'np.ce.col.unclosedProfit': 'Zmiana aktywów netto jeszcze niezamknięta',
    'np.ce.row.profit': 'Zmiana aktywów netto',
    'np.ce.row.contributions':
      'Zapisy bezpośrednio w aktywach netto: zwiększenia',
    'np.ce.row.distributions':
      'Zapisy bezpośrednio w aktywach netto: zmniejszenia',
    'np.ce.row.profitClosed': 'Przeniesione do aktywów netto bez ograniczeń',
    'np.ce.basis.title': 'Jak sklasyfikowano konta aktywów netto',
    'np.ce.basis.accounts': 'Konta aktywów netto: {count}',
    'np.forms.statement.profitAndLoss': 'sprawozdanie z działalności',
    'np.forms.statement.balanceSheet': 'sprawozdanie z sytuacji finansowej',
    'np.forms.statement.changesInEquity': 'zmiany w aktywach netto',
    'np.budgets.help':
      'Wykonanie to obroty w księdze w danym miesiącu, w kierunku samego konta (koszty i aktywa: Wn − Ma; przychody, zobowiązania i aktywa netto: Ma − Wn). Odchylenie = wykonanie − budżet: powyżej zera to przekroczenie budżetu, poniżej zera wykonanie poniżej budżetu. Grupa to suma jej kont. Zapisy zamknięcia roku są pominięte w przychodach i kosztach, jak w sprawozdaniu z działalności.',
    'np.budgets.balanceSheetNote':
      'Dla kont sytuacji finansowej (aktywa, zobowiązania, aktywa netto) wykonanie to obroty netto w okresie, nie saldo.',
    'np.budgets.root.Equity': 'Aktywa netto',
    // #89 v2 (Product/UX S4 1, 2, 4).
    'np.chart.incomeExpense': 'Przychody, wsparcie i koszty według miesięcy',
    'np.chart.income': 'Przychody i wsparcie',
    'np.pl.totalIncome': 'Przychody i wsparcie razem',
    'np.pl.totalExpense': 'Koszty razem',
    'np.ce.basis.chart':
      'Plan kont: United States - Nonprofit (net assets). Zapisy zamykające w okresie: {count}.',
    'np.cf.basis.chart':
      'Plan kont: United States - Nonprofit (net assets). Rachunki pieniężne: {cash}.',
    // #90 (task 90ui): donor restrictions on the owner's pages.
    'statement.columns.netAssetClass': 'Według ograniczeń darczyńców',
    'statement.columns.fund': 'Według funduszy',
    'fundStmt.plTitle': 'Zestawienie przychodów, kosztów i zmian sald funduszy',
    'fundStmt.bsTitle': 'Bilans według funduszy',
    'fundStmt.revenues': 'Przychody',
    'fundStmt.expenses': 'Koszty',
    'fundStmt.totalRevenues': 'Przychody razem',
    'fundStmt.totalExpenses': 'Koszty razem',
    'fundStmt.excess': 'Nadwyżka (niedobór) przychodów nad kosztami',
    'fundStmt.changes': 'Zmiany sald funduszy',
    'fundStmt.start': 'Saldo funduszu na początek',
    'fundStmt.transfers': 'Przeniesienia przychodzące (wychodzące)',
    'fundStmt.otherChanges': 'Inne zmiany sald funduszy',
    'fundStmt.end': 'Saldo funduszu na koniec',
    'fundStmt.assets': 'Aktywa',
    'fundStmt.liabilities': 'Zobowiązania',
    'fundStmt.totalAssets': 'Aktywa razem',
    'fundStmt.totalLiabilities': 'Zobowiązania razem',
    'fundStmt.fundBalances': 'Salda funduszy',
    'fundStmt.total': 'Razem',
    'fundStmt.dueFrom': 'Należność od: {fund}',
    'fundStmt.dueTo': 'Zobowiązanie wobec: {fund}',
    'fundStmt.notBalanced': 'W co najmniej jednym funduszu aktywa minus zobowiązania nie równają się saldu funduszu. Poproś agenta o sprawdzenie, do którego funduszu należy każde konto.',
    'fundStmt.notBalancedFund': 'W funduszu {fund} aktywa minus zobowiązania wynoszą {net}, a saldo funduszu {balance}. Poproś agenta o sprawdzenie, do którego funduszu należy każde konto.',
    'nav.units': 'Lokale i właściciele',
    'propUnits.title': 'Lokale',
    'propUnits.col.unit': 'Lokal',
    'propUnits.col.share': 'Udział',
    'propUnits.col.area': 'Powierzchnia (sq ft)',
    'propUnits.col.home.condominium': 'Używany jako mieszkanie',
    'propUnits.col.home.residential': 'Przeznaczony pod zabudowę mieszkaniową',
    'propUnits.col.home.none': 'Liczy się do testu mieszkaniowego',
    'propUnits.col.unitOwner': 'Właściciel lokalu w dniu {date}',
    'propUnits.noKind': 'Wybierz rodzaj stowarzyszenia w Ustawieniach, w sekcji Stowarzyszenie: wspólnota mieszkaniowa liczy powierzchnię lokali używanych jako mieszkania, stowarzyszenie osiedlowe działki przeznaczone pod zabudowę mieszkaniową.',
    'propUnits.noKindViewer': 'Rodzaj stowarzyszenia nie jest jeszcze wybrany. Właściciel wybiera go w Ustawieniach.',
    'propUnits.toSettings': 'Otwórz Ustawienia',
    'propUnits.sharesTotal': 'Udziały sumują się do {total}%, a nie do 100%.',
    'propUnits.disabled': 'Nieużywany',
    'propUnits.showDisabled': 'Pokaż nieużywane lokale',
    'propUnits.none': 'Brak lokali. Dodaj pierwszy poniżej albo poproś agenta o ich dodanie.',
    'propUnits.count.one': '{count} lokal',
    'propUnits.count.few': '{count} lokale',
    'propUnits.count.many': '{count} lokali',
    'propUnits.count.other': '{count} lokalu',
    'propUnits.yes': 'Tak',
    'propUnits.no': 'Nie',
    'propUnits.ownerUntil': '{name}, do {date}',
    'propUnits.ownerFrom': '{name}, od {date}',
    'propUnits.reasonExample': 'Na przykład akt notarialny lokalu 101.',
    'propUnits.add.title': 'Dodaj lokal',
    'propUnits.add.name': 'Lokal',
    'propUnits.add.nameHelp': 'Np. „Lokal 101”',
    'propUnits.add.nameMissing': 'Wpisz lokal.',
    'propUnits.add.share': 'Udział (%)',
    'propUnits.add.shareHelp': 'Wypełnij, jeśli opłaty dzieli się według udziałów. Do 4 miejsc po przecinku.',
    'propUnits.add.area': 'Powierzchnia (sq ft, opcjonalnie)',
    'propUnits.add.areaBad': 'Wpisz powierzchnię jako liczbę, np. 850.',
    'propUnits.add.owner': 'Właściciel lokalu (opcjonalnie)',
    'propUnits.add.ownerFrom': 'Właściciel od',
    'propUnits.add.fromMissing': 'Wpisz datę, od której właściciel posiada lokal.',
    'propUnits.add.partyMissing': 'Wpisz właściciela lokalu.',
    'propUnits.add.save': 'Dodaj lokal',
    'propUnits.add.done': 'Dodano: {unit}.',
    'propUnits.add.exists': '{unit} już istnieje. Użyj innej nazwy.',
    'propUnits.owner.title': 'Zapisz zmianę właściciela',
    'propUnits.owner.unit': 'Lokal',
    'propUnits.owner.choose': 'Wybierz lokal',
    'propUnits.owner.unitMissing': 'Wybierz lokal.',
    'propUnits.owner.party': 'Nowy właściciel lokalu',
    'propUnits.owner.from': 'Od',
    'propUnits.owner.save': 'Zapisz zmianę',
    'propUnits.owner.done': 'Od {date} właścicielem lokalu {unit} jest {party}.',
    'propUnits.withdraw.title': 'Wycofaj ostatnią zmianę',
    'propUnits.withdraw.help': 'Dla zmiany właściciela zapisanej przez pomyłkę. Wycofuje ostatnią zmianę lokalu, tę z najpóźniejszą datą „Od”; zostaje ona w historii lokalu z oznaczeniem „Wycofane”.',
    'propUnits.withdraw.willPrevious': 'Wycofuje właściciela lokalu {unit} od {date} ({party}). Od {date} właścicielem będzie {previous}.',
    'propUnits.withdraw.willNone': 'Wycofuje właściciela lokalu {unit} od {date} ({party}). Lokal {unit} nie będzie miał zapisanego właściciela.',
    'propUnits.withdraw.willBilled': '{list} nadal obciążają {party}; pozostają bez zmian.',
    'propUnits.withdraw.willBilledOne': '{list} nadal obciąża {party}; pozostaje bez zmian.',
    'propUnits.withdraw.none': 'Lokal {unit} nie ma zmiany właściciela do wycofania.',
    'propUnits.withdraw.save': 'Wycofaj',
    'propUnits.withdraw.donePrevious': 'Wycofano właściciela lokalu {unit} od {date} ({party}). Od {date} właścicielem jest {previous}, jak wcześniej.',
    'propUnits.withdraw.doneNone': 'Wycofano właściciela lokalu {unit} od {date} ({party}). Lokal {unit} nie ma teraz zapisanego właściciela.',
    'propUnits.withdraw.billedSingle': 'Zaksięgowana faktura nadal obciąża {party} za lokal {unit}: {list}. Poproś agenta o fakturę korygującą.',
    'propUnits.withdraw.billedSinglePrevious': 'Zaksięgowana faktura nadal obciąża {party} za lokal {unit}: {list}. Poproś agenta o fakturę korygującą i o wystawienie faktury dla {previous}.',
    'propUnits.withdraw.billedSeveral': 'Zaksięgowane faktury ({n}) nadal obciążają {party} za lokal {unit}: {list}. Poproś agenta o faktury korygujące.',
    'propUnits.withdraw.billedSeveralPrevious': 'Zaksięgowane faktury ({n}) nadal obciążają {party} za lokal {unit}: {list}. Poproś agenta o faktury korygujące i o wystawienie faktury dla {previous}.',
    'propUnits.withdraw.refusedNone': 'Lokal {unit} nie ma zmiany właściciela do wycofania. Nic nie zapisano.',
    'propUnits.refused.notAssociation': 'Lokale są dla ksiąg wspólnoty lub stowarzyszenia właścicieli; ta firma nim nie jest (Ustawienia, Rodzaj organizacji).',
    'propUnits.refused.share': 'Udział wynosi od 0% do 100%, z co najwyżej 4 miejscami po przecinku.',
    'propUnits.refused.ownersOutOfOrder': 'Od {date} właścicielem lokalu {unit} jest już {owner}. Wybierz inną datę. Nic nie zapisano.',
    'propUnits.refused.noParty': '{party} nie ma w księgach. Poproś agenta, aby najpierw ich dodał.',
    'propUnits.refused.noPartyAdd': '{party} nie ma jeszcze w księgach. Zostaw właściciela pustego, aby dodać lokal teraz; gdy agent doda {party}, zapisz właściciela tutaj.',
    'propUnits.refused.noUnit': '{unit} nie ma wśród lokali.',
    'unitLedger.title': '{unit}: kartoteka',
    'unitLedger.titlePlain': 'Księga lokalu',
    'unitLedger.owners': 'Właściciele',
    'unitLedger.ownersNone': 'Nie zapisano właściciela.',
    'unitLedger.ownerWithdrawn': '{name}, od {date}: wycofane',
    'unitLedger.back': 'Wszystkie lokale',
    'unitLedger.none': 'Za ten lokal nic jeszcze nie naliczono.',
    'unitLedger.lineCount.one': '{count} faktura',
    'unitLedger.lineCount.few': '{count} faktury',
    'unitLedger.lineCount.many': '{count} faktur',
    'unitLedger.lineCount.other': '{count} faktury',
    'unitLedger.col.date': 'Data',
    'unitLedger.col.invoice': 'Faktura',
    'unitLedger.col.unitOwner': 'Właściciel lokalu',
    'unitLedger.col.billed': 'Naliczono',
    'unitLedger.col.paid': 'Zapłacono',
    'unitLedger.col.outstanding': 'Do zapłaty',
    'unitLedger.creditNote': 'faktura korygująca do {invoice}',
    'unitLedger.outstanding': 'Do zapłaty za {unit}: {amount}',
    'unitLedger.allUnits': 'Wszystkie lokale',
    'unitLedger.tie': 'Do zapłaty za lokale {units} + faktury bez lokalu {noUnit} − wpłaty jeszcze nierozliczone {unapplied} = {balance}, saldo konta {account}.',
    'unitLedger.tieOff': 'Do zapłaty za lokale {units} + faktury bez lokalu {noUnit} − wpłaty jeszcze nierozliczone {unapplied} dają {sum}, ale saldo konta {account} wynosi {balance}: różnica {diff}. Poproś agenta o jej znalezienie.',
    'settings.association.title': 'Stowarzyszenie',
    'settings.association.kind': 'Rodzaj stowarzyszenia',
    'settings.association.kind.condominium': 'Stowarzyszenie zarządzające budynkiem wielolokalowym',
    'settings.association.kind.residential': 'Stowarzyszenie zarządzające osiedlem mieszkaniowym',
    'settings.association.kindNone': 'Nie wybrano',
    'settings.association.help': 'Określa, jak podgląd Form 1120-H mierzy test mieszkaniowy 85%: wspólnota liczy powierzchnię lokali używanych jako mieszkania, stowarzyszenie osiedlowe działki przeznaczone pod zabudowę mieszkaniową.',
    'settings.association.confirmKind': 'Zaznaczenie „{old}” przy każdym lokalu będzie wtedy oznaczać „{new}”. Po zmianie przejrzyj lokale.',
    'settings.association.save': 'Zapisz rodzaj',
    'settings.association.done': 'Rodzaj stowarzyszenia to teraz: {label}.',
    'settings.association.refusedNotAssociation':
      'Ta firma nie jest ustawiona jako wspólnota ani stowarzyszenie właścicieli, więc nie ma rodzaju stowarzyszenia. Jej rodzaj jest w Ustawieniach, Rodzaj organizacji.',
    'pl.class.withoutDonorRestrictions': 'Bez ograniczeń darczyńców',
    'pl.class.withDonorRestrictions': 'Z ograniczeniami darczyńców',
    'pl.groupedNote.netAssetClass':
      'Dwie kolumny: bez ograniczeń darczyńców i z ograniczeniami (wiersz, który wskazuje ograniczenie), potem suma. Zwolnienie przenosi kwotę z kolumny „z ograniczeniami” do „bez ograniczeń”: jego wiersz pokazuje + w jednej kolumnie i − w drugiej, 0 w sumie.',
    'bs.netAssets.withoutDonorRestrictions': 'W tym bez ograniczeń darczyńców',
    'bs.netAssets.withDonorRestrictions': 'W tym z ograniczeniami darczyńców',
    'nav.restrictions': 'Ograniczenia darczyńców',
    'restrictions.title': 'Ograniczenia darczyńców',
    'restrictions.intro':
      'Darowizny, które darczyńca ograniczył do celu lub czasu: ile wpłynęło, ile zwolniono i ile zostało. Zwolnienie to szkic: księguje się dopiero po zatwierdzeniu.',
    'restrictions.asOf': 'Na dzień',
    'restrictions.status': 'Pokaż',
    'restrictions.status.open': 'Otwarte (nie w pełni zwolnione)',
    'restrictions.status.released': 'Całkowicie zwolnione',
    'restrictions.status.all': 'Wszystkie',
    'restrictions.kind.Purpose': 'Cel',
    'restrictions.kind.Time': 'Czas',
    'restrictions.availableFrom': 'Można zwolnić od {date}',
    'restrictions.donor': 'Darczyńca',
    'restrictions.noDonor': 'Bez wskazanego darczyńcy',
    'restrictions.retired': 'Wycofane',
    'restrictions.due': 'Do zwolnienia',
    'restrictions.contributed': 'Otrzymano',
    'restrictions.released': 'Zwolniono',
    'restrictions.otherAmount': 'Inne (zwroty, otwarcie)',
    'restrictions.left': 'Zostało',
    'restrictions.pendingTitle': 'Szkic',
    'restrictions.pending.one': '{count} szkic zwolnienia: {amount}',
    'restrictions.pending.few': '{count} szkice zwolnień: {amount}',
    'restrictions.pending.many': '{count} szkiców zwolnień: {amount}',
    'restrictions.pending.other': '{count} szkicu zwolnień: {amount}',
    'restrictions.entries': 'Zapisy ({count})',
    'restrictions.entry.gift': 'Darowizna',
    'restrictions.entry.release': 'Zwolnienie',
    'restrictions.entry.opening': 'Stan otwarcia',
    'restrictions.entry.adjusted': 'Inne',
    'restrictions.totals': 'Razem pokazane',
    'restrictions.none':
      'Brak otwartych ograniczeń. Agent zapisuje darowiznę z ograniczeniem, wskazując ograniczenie w wierszu przychodu.',
    'restrictions.noneAll': 'Brak tu ograniczeń darczyńców.',
    'restrictions.noneAllReleased': 'Brak otwartych ograniczeń. Wszystkie ograniczenia darczyńców zostały już w pełni zwolnione lub wycofane.',
    'restrictions.showAll': 'Pokaż wszystkie ograniczenia',
    'restrictions.release': 'Zwolnij',
    'restrictions.releaseLabel': 'Zwolnienie z „{restriction}”',
    'restrictions.release.title': 'Zwolnienie z „{restriction}”',
    'restrictions.release.amount': 'Kwota',
    'restrictions.release.amountHint': 'Zostało: {left}.',
    'restrictions.release.date': 'Data',
    'restrictions.release.remark': 'Uwaga (opcjonalnie): na co wydano',
    'restrictions.release.save': 'Zapisz szkic zwolnienia',
    'restrictions.release.saving': 'Zapisywanie…',
    'restrictions.release.cancel': 'Anuluj',
    'restrictions.form.add': 'Dodaj ograniczenie',
    'restrictions.form.titleNew': 'Nowe ograniczenie darczyńcy',
    'restrictions.form.titleEdit': 'Zmień „{name}”',
    'restrictions.form.edit': 'Zmień',
    'restrictions.form.save': 'Zapisz zmiany',
    'restrictions.form.name': 'Nazwa',
    'restrictions.form.nameHint': 'Po tej nazwie znajdziesz je w wierszach i na liście. Po zapisaniu nie można jej zmienić.',
    'restrictions.form.purpose': 'Cel',
    'restrictions.form.purposeHint': 'Słowami darczyńcy: na co jest darowizna albo od kiedy.',
    'restrictions.form.kind': 'Rodzaj',
    'restrictions.form.kindPurpose': 'Na cel: zwalniane, gdy cel zostanie osiągnięty.',
    'restrictions.form.kindTime': 'Na czas: zwalniane od określonego dnia.',
    'restrictions.form.availableFrom': 'Dostępne od',
    'restrictions.form.availableFromHint': 'Dzień, od którego darowiznę można zwolnić. Zwolnienia z wcześniejszą datą są odrzucane.',
    'restrictions.form.donor': 'Darczyńca (opcjonalnie)',
    'restrictions.form.longLived': 'Na aktywa trwałe',
    'restrictions.form.longLivedHint': 'Darowizny na zakup lub budowę gruntów, budynków albo wyposażenia: ich środki to wpływ z działalności finansowej w rachunku przepływów pieniężnych.',
    'restrictions.form.retired': 'Wycofane',
    'restrictions.form.retiredHint': 'Żadna nowa darowizna nie może go wskazać. To, co zostało, nadal można zwolnić lub zwrócić, a jego kwoty zostają.',
    'restrictions.form.saved.added': 'Dodano ograniczenie „{name}”.',
    'restrictions.form.saved.changed': 'Zmieniono ograniczenie „{name}”.',
    'restrictions.form.saved.retired': 'Wycofano ograniczenie „{name}”.',
    'restrictions.form.saved.back': 'Ograniczenie „{name}” znów można wybierać.',
    'restrictions.form.refusal.taken': 'Ograniczenie o nazwie „{name}” już istnieje.',
    'restrictions.form.refusal.needDay': 'Ograniczenie na czas wymaga dnia, od którego można je zwolnić.',
    'restrictions.form.refusal.noDonor': 'Darczyńca „{name}” nie istnieje.',
    'restrictions.form.needName': 'Wpisz nazwę.',
    'restrictions.form.needPurpose': 'Wpisz cel.',
    'restrictions.form.reason': 'Ograniczenie darczyńcy, ustawione na stronie Ograniczenia darczyńców',
    'restrictions.releaseCard.facts': 'Zwalnia {amount} z „{restriction}” w dniu {date}: teraz zostało {leftNow}, po tym zwolnieniu zostanie {leftAfter}. Kwota {amount} przechodzi z aktywów netto z ograniczeniami darczyńców do aktywów netto bez ograniczeń darczyńców. Łączne aktywa netto nie zmieniają się.',
    'restrictions.releaseCard.more': 'Razem przekraczają to, co zostanie po tym zwolnieniu, więc zwolnienie zaksięgowane jako ostatnie zostanie odrzucone.',
    'restrictions.releaseCard.another': 'Na zatwierdzenie czeka jeszcze jedno zwolnienie ({amount}) z tego ograniczenia.',
    'restrictions.releaseCard.others.one': 'Na zatwierdzenie czeka jeszcze {count} zwolnienie ({amount}) z tego ograniczenia.',
    'restrictions.releaseCard.others.few': 'Na zatwierdzenie czekają jeszcze {count} inne zwolnienia ({amount}) z tego ograniczenia.',
    'restrictions.releaseCard.others.many': 'Na zatwierdzenie czeka jeszcze {count} innych zwolnień ({amount}) z tego ograniczenia.',
    'restrictions.releaseCard.others.other': 'Na zatwierdzenie czeka jeszcze {count} innych zwolnień ({amount}) z tego ograniczenia.',
    'restrictions.release.waitsNote':
      'To tworzy szkic. Czeka on na zatwierdzenie i księguje się dopiero po zatwierdzeniu.',
    'restrictions.release.saved':
      'Zapisano szkic zwolnienia {name} ({amount}). Czeka na zatwierdzenie: nic nie zostanie zaksięgowane przed zatwierdzeniem.',
    'restrictions.release.openDraft': 'Otwórz szkic',
    'restrictions.release.needAmount': 'Podaj kwotę do zwolnienia.',
    'restrictions.release.needDate': 'Podaj datę.',
    'restrictions.release.badAmount': 'Podaj kwotę większą od 0.',
    'restrictions.refusal.RESTRICTION_EXCEEDED':
      'Zwolnienie {amount} z „{restriction}” to więcej, niż zostało na {date} ({left}).',
    'restrictions.refusal.lineExceeded':
      'Pobranie {amount} z „{restriction}” to więcej, niż zostało na {date} ({left}).',
    'restrictions.refusal.RESTRICTION_NOT_YET_AVAILABLE':
      '„{restriction}” można zwolnić od {availableFrom}.',
    'restrictions.refusal.RESTRICTION_NOT_ALLOWED':
      'Ograniczenie może wskazać tylko wiersz przychodu albo aktywów netto z ograniczeniami darczyńców.',
    'restrictions.refusal.RESTRICTION_REQUIRED':
      'Aktywa netto z ograniczeniami darczyńców muszą wskazywać ograniczenie, do którego należą.',
    'restrictions.refusal.RESTRICTION_DISABLED': '„{restriction}” jest wycofane: żadna nowa darowizna nie może go wskazać. Jeśli ta darowizna ma ten sam cel, najpierw przywróć je na stronie Ograniczenia darczyńców; w przeciwnym razie wybierz ograniczenie, które wskazał darczyńca.',
    'restrictions.refusal.RESTRICTION_NOT_FOUND':
      '„{restriction}” nie istnieje.',
    'restrictions.refusal.PACK_REQUIRED':
      'Ograniczenia darczyńców są dla firmy na amerykańskim planie kont US nonprofit.',
    'draft.col.donorRestriction': 'Ograniczenie darczyńcy',
    'draft.restrictionNone': 'Bez ograniczeń darczyńców',
    'restrictions.invoice.notIncome': 'Towar lub usługa w tym wierszu nie trafia na konto przychodu, więc wiersz nie może wskazać ograniczenia darczyńcy. Wpisz darowiznę na towar lub usługę księgowane jako przychód; jeśli ten wiersz nie jest darowizną z ograniczeniem, wybierz „Bez ograniczeń darczyńców”.',
    'restrictions.invoice.notIncomeAt': 'Towar lub usługa w tym wierszu trafia na konto „{account}”, a nie na konto przychodu, więc wiersz nie może wskazać ograniczenia darczyńcy. Wpisz darowiznę na towar lub usługę księgowane jako przychód; jeśli ten wiersz nie jest darowizną z ograniczeniem, wybierz „Bez ograniczeń darczyńców”.',
    'restrictions.invoice.discounted': 'Reguła cenowa daje rabat na towar lub usługę w tym wierszu, więc wiersz nie może wskazać ograniczenia darczyńcy: ograniczenie zapisałoby więcej, niż przekazano. Wpisz darowiznę na towar lub usługę bez rabatu, w kwocie faktycznie przekazanej.',
    'taxChosen.title':
      'Podatek wybrany przez Pacioli',
    'taxChosen.line':
      'Wiersz {line}',
    'taxChosen.mark':
      'Wiersz {line}: wybrane przez Pacioli',
    'taxChosen.counterpart.bill':
      'Podatek pozycji to szablon sprzedażowy, więc Pacioli użyło szablonu zakupowego o tej samej stawce i tym samym rodzaju. Porównaj z fakturą dostawcy.',
    'taxChosen.counterpart.sale':
      'Podatek pozycji to szablon zakupowy, więc Pacioli użyło szablonu sprzedażowego o tej samej stawce i tym samym rodzaju. Sprawdź, czy pasuje do tej sprzedaży.',
    'taxChosen.order.bill':
      'Podatek pozycji to szablon sprzedażowy, więc Pacioli użyło podatku z zamówienia {order}.',
    'taxChosen.order.sale':
      'Podatek pozycji to szablon zakupowy, więc Pacioli użyło podatku z zamówienia {order}.',
    'taxChosen.orderCounterpart.bill':
      'Podatek w zamówieniu {order} to szablon sprzedażowy, więc Pacioli użyło szablonu zakupowego o tej samej stawce i tym samym rodzaju. Porównaj z fakturą dostawcy.',
    'taxChosen.orderCounterpart.sale':
      'Podatek w zamówieniu {order} to szablon zakupowy, więc Pacioli użyło szablonu sprzedażowego o tej samej stawce i tym samym rodzaju. Sprawdź, czy pasuje do tej sprzedaży.',
    'taxChosen.orderDiffers.bill':
      'W zamówieniu {order} jest {orderTax}, a podatek pozycji to {itemTax}. Pacioli użyło podatku z zamówienia. Porównaj z fakturą dostawcy.',
    'taxChosen.orderDiffers.sale':
      'W zamówieniu {order} jest {orderTax}, a podatek pozycji to {itemTax}. Pacioli użyło podatku z zamówienia. Sprawdź, czy to właściwa stawka dla tego towaru.',
    'taxChosen.orderOnly.bill':
      'Pozycja nie ma podatku, więc Pacioli użyło podatku z zamówienia {order}: {orderTax}. Porównaj z fakturą dostawcy.',
    'taxChosen.orderOnly.sale':
      'Pozycja nie ma podatku, więc Pacioli użyło podatku z zamówienia {order}: {orderTax}. Sprawdź, czy to właściwa stawka dla tego towaru.',
    'taxChosen.itemCutEnded.bill':
      'W zamówieniu {order} jest {orderTax}, ale towar przyjęto {received}, a stawka 8% obowiązywała do {through}. Pacioli użyło {tax}, podatku pozycji. Jeśli na fakturze dostawcy jest 8%, poproś agenta, by użył tej stawki.',
    'taxChosen.itemCutEnded.sale':
      'W zamówieniu {order} jest {orderTax}, ale stawka 8% obowiązywała do {through}, a liczy się dzień {day}. Pacioli użyło {tax}, podatku pozycji. Sprawdź, czy to właściwa stawka dla tego towaru.',
    'taxChosen.itemCutEnded.part':
      'Do {through} przyjęto {early} z {units}: jeśli ta część ma mieć 8%, poproś agenta o osobną fakturę na nią.',
    'taxChosen.itemCutOutside.bill':
      'W zamówieniu {order} jest {orderTax}, ale Pacioli nie zna stawki 8% na dzień {day}. Użyło {tax}, podatku pozycji. Porównaj z fakturą dostawcy.',
    'taxChosen.itemCutOutside.sale':
      'W zamówieniu {order} jest {orderTax}, ale Pacioli nie zna stawki 8% na dzień {day}. Użyło {tax}, podatku pozycji. Sprawdź, czy to właściwa stawka dla tego towaru.',
    'taxChosen.itemOrderNoGst.bill':
      'W zamówieniu {order} jest {orderTax}, który wymaga numeru rejestracyjnego GST, a w Ustawieniach firma go nie ma. Pacioli użyło {tax}, podatku pozycji. Porównaj z fakturą dostawcy.',
    'taxChosen.itemOrderNoGst.sale':
      'W zamówieniu {order} jest {orderTax}, który wymaga numeru rejestracyjnego GST, a w Ustawieniach firma go nie ma. Pacioli użyło {tax}, podatku pozycji. Sprawdź, czy to właściwa stawka dla tego towaru.',
    'taxChosen.itemOrderOther.bill':
      'Podatek w zamówieniu {order}, {orderTax}, to szablon sprzedażowy i żaden szablon zakupowy wyraźnie mu nie odpowiada. Pacioli użyło {tax}, podatku pozycji. Porównaj z fakturą dostawcy.',
    'taxChosen.itemOrderOther.sale':
      'Podatek w zamówieniu {order}, {orderTax}, to szablon zakupowy i żaden szablon sprzedażowy wyraźnie mu nie odpowiada. Pacioli użyło {tax}, podatku pozycji. Sprawdź, czy to właściwa stawka dla tego towaru.',
    'taxChosen.itemOrderNone.bill':
      'Zamówienie {order} nie ma podatku w tym wierszu. Pacioli użyło {tax}, podatku pozycji. Porównaj z fakturą dostawcy.',
    'taxChosen.itemOrderNone.sale':
      'Zamówienie {order} nie ma podatku w tym wierszu. Pacioli użyło {tax}, podatku pozycji. Sprawdź, czy to właściwa stawka dla tego towaru.',
    'draft.lineRefusal.itemDefaultTaxPurchase':
      'Pozycja {item} ma domyślnie szablon podatku {tax}, który jest sprzedażowy. Do tego zakupu wybierz {takes} albo inny szablon podatku.',
    'draft.lineRefusal.itemDefaultTaxSale':
      'Pozycja {item} ma domyślnie szablon podatku {tax}, który jest zakupowy. Do tej sprzedaży wybierz {takes} albo inny szablon podatku.',
    'draft.lineRefusal.itemDefaultTaxPurchaseNone':
      'Pozycja {item} ma domyślnie szablon podatku {tax}, który jest sprzedażowy. Do tego zakupu wybierz szablon zakupowy.',
    'draft.lineRefusal.itemDefaultTaxSaleNone':
      'Pozycja {item} ma domyślnie szablon podatku {tax}, który jest zakupowy. Do tej sprzedaży wybierz szablon sprzedażowy.',
    'draft.lineRefusal.itemDefaultTax':
      'Pozycja {item} ma domyślny szablon podatku {tax}, który księgi stosują do każdego wiersza tej pozycji. Wybierz dla tego wiersza {tax} albo inny szablon podatku.',
    'draft.lineRefusal.discountsOff': 'Reguła cenowa {rule} daje rabat na ten towar lub usługę, ale rabaty są wyłączone w ustawieniach księgowych firmy, więc tego wiersza nie można zapisać. Poproś agenta o włączenie rabatów, z kontem rabatów, albo o wyłączenie reguły.',
    'draft.lineRefusal.couponOnly': 'Reguła cenowa {rule} daje rabat na ten towar lub usługę tylko z kodem rabatowym, a ta faktura nie ma żadnego z jej kodów. Pacioli i tak udzieliłby rabatu, więc tego wiersza nie można zapisać. Poproś agenta o zapisanie faktury z kodem rabatowym reguły albo o wyłączenie reguły.',
    'draft.lineRefusal.freeItems': 'Reguła cenowa {rule} dodaje darmowe towary, których Pacioli nie przyjmuje na fakturach, więc tego wiersza nie można zapisać. Poproś agenta o wyłączenie reguły.',
    'draft.lineRefusal.freeItemAdded': 'Reguła cenowa dodała do tej faktury darmowy towar: {item}. Pacioli nie przyjmuje darmowych towarów na fakturach, więc faktury nie można zapisać. Poproś agenta o wyłączenie reguły, która go dodaje.',
    'draft.lineRefusal.otherUnit': 'Reguła cenowa {rule} wycenia ten towar lub usługę za jednostkę {stockUnit}, a jednostka tego wiersza to {unit}, więc tego wiersza nie można zapisać. Poproś agenta o wpisanie tego wiersza w jednostce {stockUnit}.',
    // task 108b (issue 108): the Accounting books page.
    'nav.accountingBooks': 'Księgi rachunkowe',
    'books.title': 'Księgi rachunkowe',
    'books.intro':
      'Księgi, które okólnik 133 każe prowadzić małej lub średniej firmie, odczytane z księgi głównej w kolumnach samego okólnika. Podgląd: Pacioli niczego nie składa.',
    'books.intro.tt99': 'Księgi, które okólnik 99/2025 każe prowadzić przedsiębiorstwu, odczytane z księgi głównej w kolumnach samych wzorów (okólnik podaje wzory do wglądu: firma może zaprojektować własne). Podgląd: Pacioli niczego nie składa.',
    'books.formsLink': 'Formularze ustawowe',
    'books.earlierTypeLine': 'Do {to} typem tej firmy był: {type}; jej księgi za ten czas odczytuje się dla okresu kończącego się najpóźniej {to}.',
    'forms.booksLink': 'Księgi rachunkowe (okólnik 133)',
    'forms.booksLink.tt99': 'Księgi rachunkowe (okólnik 99)',
    'books.all': 'Wszystkie księgi',
    'books.unknown': 'Nie ma tu księgi {book} do otwarcia.',
    'books.intro.household': 'Księgi, które okólnik 152/2025 każe prowadzić gospodarstwu domowemu prowadzącemu działalność, wypełnione z zapisów we własnych kolumnach okólnika: S1a-HKD, S2a-HKD albo S2b-HKD do S2e-HKD, według statusu podatkowego, oraz S3a-HKD przy innych podatkach. Gospodarstwo nie jest przedsiębiorstwem, więc księgi okólnika 133 nie są wymienione. Podgląd: Pacioli niczego nie składa.',
    'books.notOwn.household': '{book} to księga według okólnika 133/2016, dla przedsiębiorstwa. Gospodarstwo domowe prowadzące działalność nim nie jest: jego księgi są poniżej.',
    'books.intro.micro': 'Księgi, które okólnik 58/2026 każe prowadzić mikroprzedsiębiorstwu, zależnie od grupy podatkowej, wypełnione z zapisów we własnych kolumnach okólnika. Księgi okólnika 133 nie są wymienione: nie są księgami mikroprzedsiębiorstwa. Podgląd: Pacioli niczego nie składa.',
    'books.micro.tt132': 'Ten rok obrotowy zaczął się {date}, przed 1 lipca 2026, więc obowiązuje okólnik 132/2018, nie 58/2026 (art. 12). Pacioli nie ma ksiąg według okólnika 132: księgi okólnika 58 pokazują tylko liczby.',
    'books.micro.tt132NotPrinted': 'Ten okres należy do roku obrotowego wciąż według okólnika 132/2018 (rozpoczętego przed 1 lipca 2026), więc Pacioli pokazuje księgę okólnika 58 na ekranie, ale jej nie drukuje: wydrukowana księga okólnika 58 wyglądałaby na prowadzoną według złego okólnika. Wydrukuj okres z roku obrotowego rozpoczynającego się 1 lipca 2026 lub później.',
    'books.micro.noGroup': 'Nie ustawiono grupy podatkowej, więc żadna księga okólnika 58 nie jest jeszcze prowadzona: o tym, które, decyduje grupa (metody VAT i CIT) (art. 4 ust. 1). Właściciel ustawia ją w Ustawieniach, na karcie rodzaju organizacji.',
    'books.micro.group': 'Dziś, {date}: grupa podatkowa {group} ({words}); ta firma prowadzi {books}.',
    'books.micro.groupOn': 'W dniu {date}: grupa podatkowa {group} ({words}); ta firma prowadzi {books}.',
    'books.micro.tt132Wait':
      'Ten rok obrotowy zaczął się {date}, przed 1 lipca 2026, więc obowiązuje okólnik 132/2018 (art. 12). Pacioli nie ma ksiąg według okólnika 132, a grupy podatkowe okólnika 58 zaczynają się od {first}, więc za ten rok nie pokazuje się żadnej księgi.',
    'books.micro.notYet':
      'Grupy podatkowe okólnika 58 obowiązują tę firmę od {first}, więc wcześniej nie pokazuje się żadnej księgi.',
    'books.micro.next':
      'Od {date}: grupa podatkowa {group} ({words}); ta firma prowadzi {books}.',
    'books.micro.noGroupFrom':
      'Nie ustawiono jeszcze grupy podatkowej od {date}: o tym, które księgi okólnika 58 firma prowadzi, decyduje grupa (metody VAT i CIT) (art. 4 ust. 1). Właściciel ustawia ją w Ustawieniach, na karcie rodzaju organizacji.',
    'books.micro.from':
      'Od {date}',
    'books.micro.optional':
      'Każda grupa podatkowa może też prowadzić {books} (okólnik 58/2026 art. 9 ust. 1).',
    'books.micro.noGroupYet':
      'Brak grupy podatkowej',
    'books.micro.notKeptBy':
      'Grupa podatkowa {group} nie prowadzi tej księgi',
    'books.micro.notKeptPeriod':
      'Brak danych: {book} prowadzi się w grupie podatkowej {groups} (okólnik 58/2026), a od {from} do {to} firma nie jest w żadnej grupie, która ją prowadzi.',
    'books.notOwn.micro': '{book} to księga według okólnika 133/2016. Mikroprzedsiębiorstwo prowadzi księgi według okólnika 58/2026 (w roku obrotowym rozpoczętym przed 1 lipca 2026: okólnika 132/2018).',
    'books.noneYet': 'Żadnej z własnych ksiąg tej firmy nie ma jeszcze w Pacioli.',
    'books.notApplies': 'Nie dotyczy tej firmy',
    'books.others': 'Księgi innych okólników ({n}): nie dotyczą tej firmy',
    'books.others.household': 'Księgi, których żaden Twój status podatkowy w tym roku obrotowym nie wymaga ({n})',
    'books.statusDays': 'Otwarta na dni, w których Twój status podatkowy wymaga tej księgi w tym roku obrotowym, od {from} do {to}: dni innego statusu wmieszałyby jego kwoty. Wybierz inny okres powyżej.',
    'books.statusDaysMixed': 'Twój status podatkowy wymaga tej księgi od {from} do {to}. Ten okres obejmuje też dni innego statusu, więc jego kwoty się mieszają.',
    'books.statusDaysOutside': 'Twój status podatkowy wymaga tej księgi od {from} do {to}. Ten okres leży poza tymi dniami: to, co pokazuje, pochodzi z dni innego statusu.',
    'books.statusDaysLink': 'Otwórz na te dni',
    'books.choose': 'Księga',
    'books.account': 'Konto',
    'books.accountHint': 'np. {code}',
    'books.party': 'Kontrahent',
    'books.narrow': 'Pokaż',
    'books.pdf': 'Zapisz jako PDF',
    'books.preview':
      'Podgląd: miejscowy księgowy nie sprawdził jeszcze układu tej księgi.',
    'books.source': 'Układ odczytany z:',
    'books.empty': 'Brak zapisów w tej księdze za ten okres.',
    'books.row.closing': 'Saldo zamknięcia',
    'books.row.quarterToDate': 'Suma od początku kwartału',
    'books.row.monthClosing': 'Saldo na koniec miesiąca',
    'books.row.monthTotal': 'Suma miesiąca',
    'books.row.total': 'Razem',
    'books.row.movements': 'Zapisy okresu',
    'books.row.opening': 'Saldo otwarcia',
    'books.row.priceDifference': 'Koszt średni ważony minus koszt w księdze',
    'books.row.payablePit': 'Podatek dochodowy od osób fizycznych należny',
    'books.row.pitReduction': 'PIT obniżony o 30% (dekret 398/2026)',
    'books.row.payableVat': 'VAT należny',
    'books.row.payableVatCutBack': 'Bez obniżki VAT do 31.12.2026: jeśli złożono deklaracje z obniżką, wraca mniej',
    'books.row.payableVatCut': 'Bez obniżki VAT do 31.12.2026: nawet jedna piąta może nie być należna, jeśli faktura pokazuje obniżkę',
    'books.row.groupVatCutOff': 'Odjęta obniżka VAT',
    'books.row.payableVatFull': 'Przed obniżką: VAT według pełnej stawki',
    'books.row.payableVatCutOff': 'Odjęta obniżka VAT, od przychodu wpisanego przez właściciela jako zafakturowany z nią (dekret 174/2025)',
    'books.row.payableVatCutRest': 'Część przychodu jest według pełnej stawki: nic dla niej nie wpisano, kwota nie pasuje już do ksiąg albo daty tej księgi obejmują tylko część wpisanego okresu',
    'books.row.groupPit': 'Podatek dochodowy od osób fizycznych',
    'books.row.taxWorkedOut': 'Podatek policzony od przychodu powyżej',
    'books.row.groupCit': 'CIT',
    'books.row.taxWorkedOutPart': 'Podatek policzony od przychodu powyżej, niepełny: część przychodu nie ma kwoty tego podatku',
    'books.row.taxNotCounted': 'Przychody finansowe, nieujęte w CIT powyżej; odsetki od lokat i pożyczek też są opodatkowane',
    'books.row.taxWorkedOut.vat': 'VAT policzony od przychodu powyżej',
    'books.row.taxWorkedOutPart.vat': 'VAT policzony od przychodu powyżej, niepełny: część przychodu nie ma kwoty tego podatku',
    'books.row.payable.vat': 'VAT zaksięgowany za okres',
    'books.row.taxWorkedOut.cit': 'CIT policzony od przychodu powyżej',
    'books.row.taxWorkedOutPart.cit': 'CIT policzony od przychodu powyżej, niepełny: część przychodu nie ma kwoty tego podatku',
    'books.row.payable.cit': 'CIT zaksięgowany za okres',
    'books.row.taxNotBooked': 'Kwota w księgach różni się od podatku policzonego powyżej. Pacioli sam go nie księguje: robi to księgowy lub agent',
    'books.row.groupVat': 'VAT',
    'books.row.groupTotal': 'Razem',
    'books.row.closingPayable': 'Podatek należny na koniec',
    'books.row.closingCarried': 'VAT do odliczenia na następny okres',
    'books.row.refunded': 'VAT zwrócony',
    'books.row.paid': 'Podatek zapłacony',
    'books.row.payable': 'Podatek należny',
    'books.row.openingPayable': 'Podatek należny na początek',
    'books.row.openingCarried': 'VAT do odliczenia przeniesiony',
    'books.row.totalOut': 'Wypływy w okresie',
    'books.row.totalIn': 'Wpływy w okresie',
    'books.layout.VN-S12-DNN': 'Dla 131 i 331: jedna część na konto i kontrahenta (wiersze bez kontrahenta w osobnej części), każda z saldem otwarcia, wierszami rozbitymi według konta przeciwstawnego (E) i saldem po każdym wierszu (4 Winien, 5 Ma). Kolumna 1 (termin skonta) jest pusta: Pacioli go nie prowadzi. Tylko w đồng.',
    'books.layout.VN-S09-DNN': 'Z ewidencji środków trwałych, jedna część na rodzaj środka: środki używane w jakimś momencie okresu. B i C to zapis zakupu (puste, gdy środek wszedł z bilansem otwarcia lub żaden zapis nie pasuje); E (kraj produkcji) jest puste; 2 i 3 to stawka i roczny odpis liniowy; 4 to umorzenie do dnia zbycia; I, K i L to zapis, data i uwaga zbycia.',
    'books.layout.VN-S13-DNN':
      'Dla 131 i 331: jedna część na konto, kontrahenta i walutę, każdy wiersz w walucie i w đồng. Kolumna 1 to kurs, po którym zaksięgowano wiersz (đồng = kurs × kwota w walucie): przy zapłacie to kurs księgowy należności, który może się różnić od kursu banku z tego dnia. Kwota w walucie wiersza pochodzi z samego wiersza księgi, z sumy faktury lub korekty, a przy zaliczce bez faktury z jedynego wiersza kasy lub banku w tej walucie na tym samym dowodzie (wiersz to mówi). Wycena jest tylko w đồng. Każdy inny wiersz mówi „brak kwoty w walucie”, a kontrola go wymienia. Aby księga sama trzymała kwotę w walucie, załóż konto w tej walucie (subkonto USD dla 131 lub 331) przed pierwszym zapisem. Kolumna 2 (termin skonta) jest pusta: Pacioli go nie prowadzi.',
    'books.layout.VN-S14-DNN':
      'Dla 136, 138, 141, 334, 336 i 338: jedna część na konto, kontrahenta i walutę, każdy wiersz w walucie i w đồng. Kolumna 1 to kurs, po którym zaksięgowano wiersz (đồng = kurs × kwota w walucie). Kwota w walucie wiersza pochodzi z samego wiersza księgi lub, przy zapisie bez faktury, z jedynego wiersza kasy lub banku w tej walucie na tym samym dowodzie (wiersz to mówi). Wycena jest tylko w đồng. Każdy inny wiersz mówi „brak kwoty w walucie”, a kontrola go wymienia. Aby księga sama trzymała kwotę w walucie, załóż konto w tej walucie przed pierwszym zapisem.',
    'books.layout.VN-S05-DNN': 'Depozyty w đồng (1121), jedna część na rachunek bankowy, z nazwą konta w nagłówku (powinna podawać bank i numer rachunku). Kolumna 3 to stan w banku po każdym wierszu. Depozytów w walucie obcej (1122) nie ma w tej księdze.',
    'books.layout.VN-S04b-DNN': 'Księga kasowa z kontem przeciwstawnym (F), dla księgowego: gotówka w đồng (1111), jedna część na kasę, saldo (3) po każdym wierszu.',
    'books.layout.VN-S04a-DNN': 'Gotówka w đồng (1111), jedna część na kasę. Kolumna 3 to gotówka na koniec każdego dnia, w ostatnim wierszu dnia. Gotówki w walucie obcej (1112) nie ma w tej księdze.',
    'books.layout.VN-S03b-DNN': 'Jedna część na konto 1. poziomu z saldem lub obrotem, z wierszami jego kont podrzędnych, miesiącami: suma miesiąca, saldo na koniec miesiąca i suma od początku kwartału. Salda stoją po stronie Winien lub Ma. Kolumna E (strona dziennika) jest pusta; G to wiersz w S03a-DNN. Rok niezamknięty przez 911 przenosi przychody i koszty do salda otwarcia następnego roku.',
    'books.layout.VN-S03a-DNN': 'Każdy zapis okresu, wiersz po wierszu, najpierw wiersze Winien, jeden wiersz na konto; kolumna H to konto danego wiersza. Pacioli nie prowadzi dzienników specjalnych, więc są tu wszystkie zapisy, i nie dzieli na strony: „Cộng” to suma okresu.',
    'books.sourceSecondary': 'Układ odczytano z kopii wzorów okólnika w bazie prawnej, nie z dziennika urzędowego:',
    'books.layoutTitle': 'Jak czytać tę księgę',
    'books.problem.party': 'Nie ma kontrahenta o nazwie „{party}”: wybierz go z listy.',
    'books.problem.accountOnly': '{book} pokazuje tylko {accounts}.',
    'books.problem.accountMatches': 'Kod {account} ma kilka kont: podaj nazwę konta.',
    'books.problem.account': 'Nie ma konta {account} w tym planie kont.',
    'books.check.title': 'Kontrole księgi',
    'books.check.ties': 'zgadza się',
    'books.check.differs': 'nie zgadza się',
    'books.check.alertTitle': 'Ta księga nie zgadza się z księgą główną',
    'books.check.noticeTitle': 'Wiersze do sprawdzenia',
    'books.check.noticeWhy':
      'Księga zgadza się z księgą główną. Niektóre wiersze nie mają kwoty w walucie albo jedno z sald, w walucie lub w đồng, wynosi 0 bez drugiego: są wymienione pod księgą. Sprawdź je, zanim oprzesz się na kwotach w walucie.',
    'books.check.toLookAt': 'do sprawdzenia',
    'books.check.why':
      'Jej kwoty różnią się od zestawienia obrotów i sald za ten sam okres. Różnice są wymienione pod księgą: sprawdź te zapisy, zanim na niej polegniesz.',
    'books.check.journal-balances-and-equals-trial-balance':
      'Winien = Ma = obroty zestawienia obrotów i sald',
    'books.check.sections-equal-trial-balance':
      'Salda i obroty każdej części = zestawienie obrotów i sald',
    'books.check.register-equals-ledger':
      'Wartość początkowa i umorzenie w ewidencji = salda kont',
    'books.check.foreign-sections-equal-party-book':
      'Đồng każdego kontrahenta, we wszystkich walutach i tylko w đồng, = jego część rozrachunków',
    'books.check.foreign-amounts-recorded':
      'Każdy wiersz ma kwotę w walucie',
    'books.check.foreign-balance-equals-open-invoices':
      'Saldo w walucie = to, co otwarte faktury jeszcze winne + wiersze bez faktury',
    'books.check.foreign-zero-dong-left':
      'Salda w walucie i w đồng dochodzą do 0 razem',
    'books.check.toLookAtCount': '({count} do sprawdzenia)',
    'books.foreign.missing.noForeignLine':
      'dokument nie ma linii kasowej ani bankowej w walucie obcej',
    'books.foreign.missing.twoForeignLines':
      'dokument ma więcej niż jedną linię w walucie obcej',
    'books.foreign.missing.otherLines':
      'dokument ma inną linię na tym koncie albo innego kontrahenta',
    'books.foreign.missing.extraLines':
      'dokument ma inną linię (opłatę, różnicę kursową zapisaną ręcznie)',
    'books.foreign.missing.amountsDiffer':
      'kwota w đồng linii pieniężnej jest inna (opłata albo podział)',
    'books.foreign.missing.invoiceRows':
      'linie faktury na koncie nie dają jej całej kwoty',
    'books.foreign.missing.adjustment':
      'korekta tylko w đồng na koncie w walucie obcej',
    'books.foreign.missing.notKept':
      'dokument nie zapisuje kwoty w walucie obcej',
    'books.foreign.inOpening': 'w saldzie otwarcia, bez własnego wiersza',
    'books.foreign.zeroForeign.debit': '{zero}, zostaje {amount} po stronie Wn',
    'books.foreign.zeroForeign.credit':
      '{zero}, zostaje {amount} po stronie Ma',
    'books.foreign.zeroDong.debit': 'zostaje {amount} po stronie Wn, {zero}',
    'books.foreign.zeroDong.credit': 'zostaje {amount} po stronie Ma, {zero}',
    'books.about.VN-S03a-DNN':
      'Każdy zapis w kolejności dat, każdy wiersz z kontem i kwotą Winien lub Ma: księga, z której księguje się do księgi głównej.',
    'books.about.VN-S03b-DNN':
      'Saldo otwarcia każdego konta, jego zapisy miesiąc po miesiącu z kontem przeciwstawnym i saldo zamknięcia.',
    'books.about.VN-S04a-DNN':
      'Księga kasjera: gotówka przyjęta i wypłacona, dowód po dowodzie, i stan kasy.',
    'books.about.VN-S04b-DNN':
      'Księga kasowa księgowego: ta sama gotówka, z kontem przeciwstawnym każdej wpłaty i wypłaty.',
    'books.about.VN-S05-DNN':
      'Wpłaty na każdy rachunek bankowy i wypłaty z niego oraz to, co na nim zostało.',
    'books.about.VN-S09-DNN':
      'Każdy środek trwały: od kiedy jest w użyciu, wartość początkowa, umorzenie oraz kiedy i dlaczego zszedł z ewidencji.',
    'books.about.VN-S12-DNN':
      'Ile winien każdy odbiorca i ile jesteśmy winni każdemu dostawcy, zapis po zapisie, z saldem.',
    'books.name.VN-S03a-DNN': 'Dziennik ogólny',
    'books.about.VN-S13-DNN':
      'Ile każdy odbiorca jest winien i ile jesteś winien każdemu dostawcy w walucie obcej, zapis po zapisie, w walucie i w đồng.',
    'books.about.VN-S14-DNN':
      'Inne rozrachunki w walucie obcej (zaliczki, kaucje, inne należności i zobowiązania), w walucie i w đồng.',
    'books.name.VN-S03b-DNN': 'Księga główna',
    'books.name.VN-S04a-DNN': 'Księga kasowa',
    'books.name.VN-S04b-DNN': 'Księga kasowa (szczegółowa)',
    'books.name.VN-S05-DNN': 'Księga bankowa',
    'books.name.VN-S09-DNN': 'Ewidencja środków trwałych',
    'books.name.VN-S12-DNN': 'Rozrachunki z odbiorcami i dostawcami',
    'books.col.postingDate': 'Data księgowania',
    'books.name.VN-S13-DNN':
      'Rozrachunki z odbiorcami i dostawcami w walucie obcej',
    'books.name.VN-S14-DNN':
      'Inne rozrachunki w walucie obcej',
    'books.col.number': 'Numer',
    'books.col.date': 'Data',
    'books.col.description': 'Opis',
    'books.col.postedToLedger': 'Zaksięgowano w księdze głównej',
    'books.col.journalLine': 'Wiersz',
    'books.col.journalPage': 'Strona',
    'books.col.account': 'Konto',
    // Issue 204: a soft hyphen, so the column needn't be as wide as the word.
    'books.col.contraAccount': 'Konto przeciw\u00adstawne',
    'books.col.discountTerm': 'Termin skonta',
    'books.col.debit': 'Winien',
    'books.col.credit': 'Ma',
    'books.col.voucherDate': 'Data dowodu',
    'books.col.receipt': 'Wpłata',
    'books.col.payment': 'Wypłata',
    'books.col.in': 'Wpływy',
    'books.col.out': 'Wydatki',
    'books.col.deposited': 'Wpływy (wpłacone)',
    'books.col.withdrawn': 'Wydatki (wypłacone)',
    'books.col.balance': 'Saldo',
    'books.col.note': 'Uwagi',
    'books.col.seq': 'Lp.',
    'books.col.assetName': 'Środek trwały',
    'books.col.madeIn': 'Kraj produkcji',
    'books.col.inServiceMonth': 'W użyciu od',
    'books.col.assetCode': 'Numer środka trwałego',
    'books.col.cost': 'Wartość początkowa',
    'books.col.depreciationRate': 'Stawka (%)',
    'books.col.annualDepreciation': 'Rocznie',
    'books.col.depreciationToDecrease': 'Umorzenie do dnia zejścia',
    'books.col.decreaseReason': 'Przyczyna zejścia',
    'books.group.voucher': 'Dowód',
    'books.col.exchangeRate':
      'Kurs',
    'books.col.foreignCurrency':
      'Waluta obca',
    'books.col.inDong':
      'W đồng',
    'books.group.voucherNumber': 'Numer dowodu',
    'books.group.movements': 'Obroty',
    'books.group.amount': 'Kwota',
    'books.group.generalJournal': 'Dziennik ogólny',
    'books.group.depreciation': 'Umorzenie',
    'books.group.increase': 'Przyjęcie: dowód',
    'books.group.decrease': 'Zejście: dowód',
    'credentials.read.book': 'Księga rachunkowa {book}',
    'books.group.movementsDebit':
      'Obroty, Winien',
    'books.group.movementsCredit':
      'Obroty, Ma',
    'books.group.balanceDebit':
      'Saldo, Winien',
    'books.group.balanceCredit':
      'Saldo, Ma',
    'credentials.read.bookPdf': 'Księga rachunkowa {book} (PDF)',
    // task 103p (issue 103 round 4): US payroll taxes.
    'nav.payrollTaxes': 'Podatki od wynagrodzeń (USA)',
    'payrollTaxes.title': 'Podatki od wynagrodzeń (USA)',
    'payrollTaxes.preview': 'Podgląd z ksiąg, niezłożony i niezapłacony. Amerykański doradca podatkowy sprawdza go przed złożeniem Form 941 lub wpłatą: Pacioli nigdy niczego nie składa ani nie płaci.',
    'payrollTaxes.previewYear': 'Wersja wstępna z ksiąg, niezłożona i niezapłacona. Amerykańska osoba przygotowująca deklaracje sprawdza ją przed złożeniem Form 940 lub formularzy W-2 i W-3 albo przed wpłatą: Pacioli nigdy niczego nie składa ani nie płaci.',
    'payrollTaxes.noFuta': 'Bez Form 940: ta firma ma plan kont dla organizacji non-profit, przeznaczony dla organizacji 501(c)(3), a organizacja 501(c)(3) nie płaci FUTA, więc Pacioli go nie nalicza. Inna organizacja 501(c) płaci FUTA i nie jest jeszcze obsługiwana.',
    'payrollTaxes.quarter': 'Kwartał',
    'payrollTaxes.quarterName': 'Kw. {quarter}',
    'payrollTaxes.stated': 'Twój harmonogram wpłat',
    'payrollTaxes.statedNone': 'Według ksiąg',
    'payrollTaxes.statedHelp': 'Potrzebny tylko wtedy, gdy księgi nie sięgają 1 lipca sprzed dwóch lat (okres odniesienia). Nie jest zapisywany: zostaje w adresie tej strony.',
    'payrollTaxes.show': 'Pokaż',
    'payrollTaxes.needsStated': 'Księgi nie sięgają dość daleko, by ustalić, czy wpłaty są miesięczne czy półtygodniowe. Wybierz harmonogram powyżej, aby zobaczyć terminy i spóźnione wpłaty.',
    'payrollTaxes.refused.notUs': 'Podatki od wynagrodzeń dotyczą firmy w Stanach Zjednoczonych.',
    'payrollTaxes.refused.year': 'Stawek płacowych USA za ten rok nie ma jeszcze w Pacioli, więc nic nie pokazano. Dodaje się je z Publication 15 danego roku.',
    'payrollTaxes.heading': 'Kw. {quarter} {year}',
    'payrollTaxes.what': 'Wynagrodzenia wypłacone {from} – {to}, w dolarach USA, według daty wypłaty.',
    'payrollTaxes.scheduleTitle': 'Kiedy płacić podatki',
    'payrollTaxes.schedule.monthly': 'Miesięcznie',
    'payrollTaxes.schedule.semiweekly': 'Półtygodniowo',
    'payrollTaxes.schedule.unknown': 'Jeszcze nieznany',
    'payrollTaxes.why.lookbackMonthly': 'Miesięcznie: podatki {amount} w okresie odniesienia ({from} – {to}) nie przekraczają 50 000 USD (IRS Publication 15).',
    'payrollTaxes.why.lookbackSemiweekly': 'Półtygodniowo: podatki {amount} w okresie odniesienia ({from} – {to}) przekraczają 50 000 USD (IRS Publication 15).',
    'payrollTaxes.why.statedMonthly': 'Miesięcznie, jak podałeś: księgi nie sięgają {from}.',
    'payrollTaxes.why.statedSemiweekly': 'Półtygodniowo, jak podałeś: księgi nie sięgają {from}.',
    'payrollTaxes.why.carried': 'Półtygodniowo: podatki osiągnęły 100 000 USD w jednym okresie wpłat w {year}, więc firma i w tym roku wpłaca półtygodniowo.',
    'payrollTaxes.why.unknown': 'Księgi nie sięgają {from}, więc harmonogramu nie da się z nich odczytać.',
    'payrollTaxes.why.nextDay': 'Podatki osiągnęły 100 000 USD w dniu {days}: płatne następnego dnia roboczego.',
    'payrollTaxes.why.nextDaySwitch': 'Podatki osiągnęły 100 000 USD w dniu {days}: płatne następnego dnia roboczego, a od {since} firma wpłaca półtygodniowo do końca {year} i przez cały {next}.',
    'payrollTaxes.schedule.switch': "Miesięcznie do {until}, półtygodniowo od {since}",
    'payrollTaxes.why.switched': "Podatki osiągnęły 100 000 USD w dniu {day}, więc od {since} firma wpłaca półtygodniowo do końca {year} i przez cały {next} (podatki z tego dnia były płatne następnego dnia roboczego).",
    'payrollTaxes.why.before': 'Wcześniej {why}',
    'payrollTaxes.why.nextDayLater': 'Później w {year} podatki osiągnęły 100 000 USD w dniu {days} (płatne następnego dnia roboczego), a od {since} firma wpłaca półtygodniowo do końca {year} i przez cały {next}.',
    'payrollTaxes.priorZero': "Poprzedni kwartał ({prior}) nie miał podatków. Pacioli nie traktuje tego jako poniżej 2500 USD; jeśli doradca tak to traktuje, podatki z tego kwartału można zapłacić z deklaracją i żaden nie jest spóźniony.",
    'payrollTaxes.pastDue': "Wciąż niezapłacone za {quarter}: {amount} po terminie.",
    'payrollTaxes.pastDueOpen': "Otwórz {quarter}",
    'payrollTaxes.duesTitle': 'Należne wpłaty',
    'payrollTaxes.duesNotFiled': 'Z wpłat w księgach: podgląd, nie potwierdzenie tego, co otrzymał IRS.',
    'payrollTaxes.noDues': 'W tym kwartale brak podatków Form 941.',
    'payrollTaxes.noDuesUnknown': 'Brak terminów, dopóki harmonogram nie jest znany.',
    'payrollTaxes.noPenalty': 'Nie wylicza się kar ani nie stosuje zasady IRS o drobnym niedoborze (100 USD lub 2%): to decyzja doradcy.',
    'payrollTaxes.col.wagesPaid': 'Wypłata',
    'payrollTaxes.col.due': 'Termin',
    'payrollTaxes.col.amount': 'Podatki',
    'payrollTaxes.col.state': 'Wpłata',
    'payrollTaxes.kind.monthly': 'Wpłata miesięczna',
    'payrollTaxes.kind.semiweekly': 'Wpłata półtygodniowa',
    'payrollTaxes.kind.next-day': '100 000 USD: następny dzień roboczy',
    'payrollTaxes.kind.with-return': 'Poniżej 2500 USD: można zapłacić z deklaracją',
    'payrollTaxes.status.paid': 'Zapłacono w terminie',
    'payrollTaxes.status.late': 'Zapłacono z opóźnieniem (dni: {days}), {paidOn}',
    'payrollTaxes.status.short': 'Niedopłata: zapłacono {paid}, po terminie (dni: {days})',
    'payrollTaxes.status.unpaid': 'Niezapłacone, po terminie (dni: {days})',
    'payrollTaxes.status.open': 'Jeszcze nie wymagalne',
    'payrollTaxes.status.none': 'Nic do zapłaty',
    'payrollTaxes.formTitle': 'Form 941 za kw. {quarter} {year}, podgląd',
    'payrollTaxes.col.line': 'Wiersz',
    'payrollTaxes.col.wages': 'Wynagrodzenia',
    'payrollTaxes.col.tax': 'Kwota',
    'payrollTaxes.line.1': 'Pracownicy opłaceni w okresie obejmującym 12. dzień ostatniego miesiąca kwartału',
    'payrollTaxes.line.2': 'Wynagrodzenia, napiwki i inne wypłaty',
    'payrollTaxes.line.3': 'Potrącony federalny podatek dochodowy',
    'payrollTaxes.line.5a': 'Wynagrodzenia podlegające Social Security (12,4%)',
    'payrollTaxes.line.5b': 'Napiwki podlegające Social Security (12,4%)',
    'payrollTaxes.line.5c': 'Wynagrodzenia i napiwki podlegające Medicare (2,9%)',
    'payrollTaxes.line.5d': 'Wynagrodzenia podlegające dodatkowemu Medicare (0,9%)',
    'payrollTaxes.line.5e': 'Podatki Social Security i Medicare',
    'payrollTaxes.line.5f': 'Podatek z sekcji 3121(q) od niezgłoszonych napiwków',
    'payrollTaxes.line.6': 'Podatki razem przed korektami',
    'payrollTaxes.line.7': 'Ułamki centów',
    'payrollTaxes.line.8': 'Wynagrodzenie chorobowe',
    'payrollTaxes.line.9': 'Napiwki i grupowe ubezpieczenie na życie',
    'payrollTaxes.line.10': 'Podatki razem po korektach',
    'payrollTaxes.line.11': 'Ulga płacowa dla małych firm',
    'payrollTaxes.line.12': 'Podatki razem po ulgach',
    'payrollTaxes.line.13': 'Wpłaty za ten kwartał',
    'payrollTaxes.line.14': 'Kwota do zapłaty',
    'payrollTaxes.line.15a': 'Nadpłata',
    'payrollTaxes.balanceDue': 'Kwota do zapłaty według ksiąg: {amount}. Podgląd, niezłożony: płać dopiero po sprawdzeniu przez doradcę.',
    'payrollTaxes.overpaid': 'Nadpłata według ksiąg: {amount}. Podgląd, niezłożony: doradca decyduje o zwrocie lub zaliczeniu na następną deklarację.',
    'payrollTaxes.balanceNone': 'Według ksiąg nic do zapłaty i brak nadpłaty. Podgląd, niezłożony: sprawdza go doradca.',
    'payrollTaxes.w3.notPerPerson': 'Nic tu nie dotyczy pojedynczej osoby: W-2 każdego pracownika zostaje u dostawcy płac.',
    'payrollTaxes.w3.tie.box_2_runs.off': 'Pole 2 z księgi głównej ({actual}) różni się od federalnego podatku pobranego na listach płac ({expected}) o {difference}: zapis poza listami płac.',
    'payrollTaxes.w3.tie.box_2_runs.ok': 'Pole 2 ({actual}) równa się federalnemu podatkowi pobranemu na listach płac.',
    'payrollTaxes.w3.tie.off': 'Pole {box} ({actual}) różni się od czterech formularzy 941 ({expected}) o {difference}.',
    'payrollTaxes.w3.tie.ok': 'Pole {box} ({actual}) zgadza się z czterema formularzami 941.',
    'payrollTaxes.w3.tiesTitle': 'W-3 a cztery formularze 941',
    'payrollTaxes.w3.localityRow': '{locality}: wynagrodzenia lokalne (pole 18) {wages}; lokalny podatek dochodowy (pole 19) {tax}',
    'payrollTaxes.w3.stateRow': '{state}: wynagrodzenia stanowe (pole 16) {wages}; stanowy podatek dochodowy (pole 17) {tax}',
    'payrollTaxes.w3.cUnknown': 'Nieznana: firma nie przechowuje sum według pracowników (wybór w mapowaniu płac).',
    'payrollTaxes.w3.box.c': 'Łączna liczba formularzy W-2',
    'payrollTaxes.w3.box.7': 'Napiwki objęte Social Security',
    'payrollTaxes.w3.box.6': 'Pobrany podatek Medicare',
    'payrollTaxes.w3.box.5': 'Wynagrodzenia i napiwki objęte Medicare',
    'payrollTaxes.w3.box.4': 'Pobrany podatek Social Security',
    'payrollTaxes.w3.box.3': 'Wynagrodzenia objęte Social Security',
    'payrollTaxes.w3.box.2': 'Pobrany federalny podatek dochodowy',
    'payrollTaxes.w3.box.1': 'Wynagrodzenia, napiwki, inne świadczenia',
    'payrollTaxes.w3.col.box': 'Pole',
    'payrollTaxes.w3.what': 'Sumy roku z list płac i księgi głównej; każdy W-2 pochodzi od dostawcy płac. Wersja wstępna, niezłożona.',
    'payrollTaxes.w3.title': 'Sumy W-3 za {year}',
    'payrollTaxes.f940.tie.states.off': 'Listy płac bez przypisanego stanu: {runs}, z wynagrodzeniami FUTA {wages}. Wiersz 11 je pomija.',
    'payrollTaxes.f940.tie.states.ok': 'Wynagrodzenia FUTA każdej listy płac należą do jednego stanu.',
    'payrollTaxes.f940.tie.bases.off': 'Lista płac nie ma wynagrodzenia brutto lub wynagrodzeń FUTA, więc wiersze 3 i 7 ją pomijają. Zaimportuj ją ponownie z tymi kolumnami.',
    'payrollTaxes.f940.tie.bases.ok': 'Każda lista płac ma wynagrodzenie brutto i wynagrodzenia FUTA.',
    'payrollTaxes.f940.tie.outside_runs.off': '{actual} zaksięgowano na FUTA Payable poza zaimportowanymi listami płac, więc ich wynagrodzeń nie ma w wierszach 3 i 7. Sprawdź ten zapis.',
    'payrollTaxes.f940.tie.outside_runs.ok': 'Każda kwota naliczona na FUTA Payable pochodzi z zaimportowanej listy płac.',
    'payrollTaxes.f940.tie.futa_runs.off': 'Zapisy list płac na FUTA Payable ({actual}) różnią się od ich kolumn FUTA ({expected}) o {difference}.',
    'payrollTaxes.f940.tie.futa_runs.ok': 'Zapisy list płac na FUTA Payable ({actual}) równają się ich kolumnom FUTA.',
    'payrollTaxes.f940.tie.futa_account.short': 'Na koncie FUTA Payable brakuje dokładnie obniżenia ulgi (wiersz 11, {amount}): dostawca płac naliczył FUTA tylko według 0,6%. Nalicz {amount} poleceniem księgowania (koszt podatków od płac na FUTA Payable) i wpłać razem z FUTA za IV kwartał.',
    'payrollTaxes.f940.tie.futa_account.off': 'Wiersz 12 ({expected}) różni się od zapisów na koncie FUTA Payable ({actual}) o {difference}.',
    'payrollTaxes.f940.tie.futa_account.ok': 'Wiersz 12 ({expected}) równa się zapisom na koncie FUTA Payable za rok.',
    'payrollTaxes.f940.tiesTitle': 'Form 940 a księgi',
    'payrollTaxes.status.carried': 'Przeniesione (do 500 USD)',
    'payrollTaxes.f940.col.amountDue': 'Do wpłaty',
    'payrollTaxes.f940.col.carriedIn': 'Przeniesione',
    'payrollTaxes.f940.col.liability': 'Zobowiązanie',
    'payrollTaxes.f940.depositsWhat': 'FUTA kwartału do 500 USD przechodzi na następny kwartał; wpłata za IV kwartał obejmuje obniżenie ulgi (Schedule A). Wersja wstępna, niezłożona.',
    'payrollTaxes.f940.depositsTitle': 'Wpłaty FUTA według kwartałów',
    'payrollTaxes.f940.part5': 'Część 5: zobowiązanie FUTA według kwartałów (wiersz 12 powyżej 500 USD)',
    'payrollTaxes.f940.unallocatedRow': '{run}: wynagrodzenia FUTA {wages}; stany: {states}',
    'payrollTaxes.f940.unallocatedDo': 'Zaimportuj taką listę płac ponownie jako jedną listę na stan albo przekaż osobie przygotowującej deklarację wynagrodzenia FUTA każdego stanu do Schedule A.',
    'payrollTaxes.note.w2_runs_without_totals': 'Tylko {kept} z {total} list płac w roku zachowało sumy według pracowników ({runs} nie: zaimportowane, zanim firma to wybrała, lub przez mapowanie bez tej opcji), więc formularze W-2 nie sumują się do W-3.',
    'payrollTaxes.note.holidays_unknown': 'Terminy w {years} przesuwa się tylko poza weekendy: świąt tego roku nie ma jeszcze w Pacioli. Sprawdź datę z osobą przygotowującą deklarację.',
    'payrollTaxes.note.f940_credit_reduction': 'Obniżenie ulgi ({rates}) pochodzi z listy Departamentu Pracy USA na {year}. Należy je wpłacić razem z wpłatą za IV kwartał i jest liczone w IV kwartale części 5.',
    'payrollTaxes.note.f940_early_deposits': 'Wpłaty {amount} na FUTA Payable dokonane przed {before} nie pokryły FUTA żadnego wcześniejszego roku, więc wiersz 13 ich nie obejmuje. Jeśli któraś była nadpłatą zaliczoną na ten rok, dodaj ją sam.',
    'payrollTaxes.f940.nothingDue': 'Nic do zapłaty',
    'payrollTaxes.f940.asLine4': 'Jak wiersz 4.',
    'payrollTaxes.f940.unallocated': 'Te listy płac mają wynagrodzenia FUTA w kolumnach kilku stanów albo żadnego, więc nie mają przypisanego stanu i wiersz 11 je pomija.',
    'payrollTaxes.f940.scheduleARow': '{state}: wynagrodzenia FUTA {wages} × {rate} = {amount}',
    'payrollTaxes.f940.scheduleA': 'Schedule A (Form 940): obniżenie ulgi według stanu',
    'payrollTaxes.f940.overpaid': 'Nadpłata według ksiąg (wiersz 15): {amount}. Wersja wstępna, niezłożona: osoba przygotowująca deklarację decyduje o zwrocie lub zaliczeniu na następną deklarację.',
    'payrollTaxes.f940.balanceDue': 'Do zapłaty według ksiąg (wiersz 14): {amount}, razem z wpłatą za IV kwartał. Wersja wstępna, niezłożona: wpłać dopiero po sprawdzeniu przez osobę przygotowującą deklarację.',
    'payrollTaxes.f940.line6Here': 'Tutaj: wiersz 3 minus wiersz 7 (wynagrodzenia FUTA od dostawcy płac), bo wierszy 4 i 5 nie ma w księgach.',
    'payrollTaxes.w3.boxes8to14': 'Pola 8–14 (przypisane napiwki, opieka nad osobami zależnymi, plany niekwalifikowane, kody z pola 12, pola 13 i 14) wymagają świadczeń każdego pracownika: należą do dostawcy płac.',
    'payrollTaxes.f940.line910Here': 'Tutaj 0: Pacioli zakłada, że każde wynagrodzenie FUTA podlegało stanowemu podatkowi od bezrobocia, zapłaconemu w terminie; nie przechowuje deklaracji stanowych. Potwierdza to osoba przygotowująca deklarację.',
    'payrollTaxes.f940.noAccount': 'Brak Form 940: ten plan kont nie ma konta FUTA Payable. Jeśli firma płaci FUTA, dodaj to konto i przypisz do niego FUTA z list płac.',
    'payrollTaxes.f940.line1bYes': 'Tak: dołącza się Schedule A (Form 940)',
    'payrollTaxes.f940.line2Yes': 'Tak: dołącza się Schedule A (Form 940)',
    'payrollTaxes.f940.notInBooks': 'Nie ma tego w księgach: potrzebny jest rok każdego pracownika (wypłaty zwolnione i nadwyżka ponad 7000 USD). Wypełnia to osoba przygotowująca deklarację.',
    'payrollTaxes.f940.line.17': 'Łączne zobowiązanie podatkowe za rok (wiersze 16a + 16b + 16c + 16d = wiersz 17)',
    'payrollTaxes.f940.line.16d': 'IV kwartał (1 października – 31 grudnia)',
    'payrollTaxes.f940.line.16c': 'III kwartał (1 lipca – 30 września)',
    'payrollTaxes.f940.line.16b': 'II kwartał (1 kwietnia – 30 czerwca)',
    'payrollTaxes.f940.line.16a': 'I kwartał (1 stycznia – 31 marca)',
    'payrollTaxes.f940.line.15': 'Nadpłata (wiersz 13 − wiersz 12, jeśli wiersz 13 jest większy)',
    'payrollTaxes.f940.line.14': 'Do zapłaty (wiersz 12 − wiersz 13, jeśli wiersz 12 jest większy)',
    'payrollTaxes.f940.line.13': 'Podatek FUTA wpłacony za rok, z nadpłatą zaliczoną z poprzedniego roku',
    'payrollTaxes.f940.line.12': 'Łączny podatek FUTA po korektach (wiersze 8 + 9 + 10 + 11)',
    'payrollTaxes.f940.line.11': 'Jeśli dotyczy obniżenie ulgi: suma z Schedule A (Form 940)',
    'payrollTaxes.f940.line.10': 'Jeśli CZĘŚĆ wynagrodzeń podlegających FUTA była wyłączona ze stanowego podatku od bezrobocia lub zapłacono go z opóźnieniem',
    'payrollTaxes.f940.line.9': 'Jeśli WSZYSTKIE wynagrodzenia podlegające FUTA były wyłączone ze stanowego podatku od bezrobocia (wiersz 7 × 0,054)',
    'payrollTaxes.f940.line.8': 'Podatek FUTA przed korektami (wiersz 7 × 0,006)',
    'payrollTaxes.f940.line.7': 'Łączne wynagrodzenia podlegające FUTA (wiersz 3 − wiersz 6)',
    'payrollTaxes.f940.line.6': 'Suma częściowa (wiersz 4 + wiersz 5)',
    'payrollTaxes.f940.line.5': 'Łączne wypłaty dla każdego pracownika powyżej 7000 USD',
    'payrollTaxes.f940.line.4': 'Wypłaty zwolnione z podatku FUTA',
    'payrollTaxes.f940.line.3': 'Łączne wypłaty dla wszystkich pracowników',
    'payrollTaxes.f940.line.2': 'Jeśli wypłacano wynagrodzenia w stanie objętym obniżeniem ulgi (credit reduction)',
    'payrollTaxes.f940.line.1b': 'Jeśli podatek stanowy od bezrobocia płacono w więcej niż jednym stanie: pracodawca wielostanowy',
    'payrollTaxes.f940.line.1a': 'Jeśli podatek stanowy od bezrobocia płacono tylko w jednym stanie: jego skrót',
    'payrollTaxes.f940.col.amount': 'Kwota',
    'payrollTaxes.f940.title': 'Form 940 za {year} (FUTA)',
    'payrollTaxes.yearHeading': 'Rok {year}',
    'payrollTaxes.part.year': 'Rok (Form 940 i W-3)',
    'payrollTaxes.part.quarter': 'Kwartał (Form 941)',
    'payrollTaxes.part.label': 'Pokaż',
    'payrollTaxes.line16Title': 'Wiersz 16: harmonogram wpłat w kwartale',
    'payrollTaxes.box.under-2500': 'Wiersz 12 poniżej 2500 USD (w tym lub poprzednim kwartale) i bez dnia 100 000 USD: podatki można zapłacić z deklaracją.',
    'payrollTaxes.box.monthly': 'Wpłaty miesięczne przez cały kwartał: podatek według miesięcy.',
    'payrollTaxes.box.semiweekly': 'Wpłaty półtygodniowe przez część lub cały kwartał: Schedule B, podatek według dni wypłat.',
    'payrollTaxes.box.unknown': 'Nieznane, dopóki nie znany jest harmonogram: pokazano miesiące i dni wypłat.',
    'payrollTaxes.tiesTitle': 'Czy zgadza się z księgami?',
    'payrollTaxes.tieOk': 'Zgadza się',
    'payrollTaxes.tieOff': 'Sprawdź',
    'payrollTaxes.tie.line_3.ok': 'Wiersz 3 ({actual}) to federalny podatek potrącony w listach płac.',
    'payrollTaxes.tie.line_3.off': 'Księgowania wiersza 3 ({actual}) różnią się od podatku potrąconego w listach płac ({expected}) o {difference}.',
    'payrollTaxes.tie.line_7.ok': 'Social Security i Medicare w księgach ({actual}) zgadzają się z wierszem 5e w granicach zaokrągleń ({difference} w wierszu 7).',
    'payrollTaxes.tie.line_7.off': 'Social Security i Medicare w księgach ({actual}) różnią się od wiersza 5e ({expected}) o {difference}: więcej niż zaokrąglenie albo listy płac brak kolumn wynagrodzeń.',
    'payrollTaxes.tie.outside_runs.ok': 'Każda kwota na kontach Form 941 pochodzi z zaimportowanej listy płac.',
    'payrollTaxes.tie.outside_runs.off': '{actual} zaksięgowano na kontach Form 941 poza zaimportowaną listą płac, więc jej wynagrodzeń nie ma w wierszach 2 i 5. Sprawdź te księgowania.',
    'payrollTaxes.tie.bases.ok': 'Każda lista płac ma kolumny wynagrodzeń (federalną, Social Security, Medicare).',
    'payrollTaxes.tie.bases.off': 'Lista płac nie ma kolumny wynagrodzeń, więc wiersze 2 i 5 ją pomijają. Zaimportuj ją z kolumnami wynagrodzeń.',
    'payrollTaxes.notInBooks': 'Wiersze 5f, 8, 9 i 11 wynoszą 0: nie ma ich w księgach. Wiersz 13 nie zalicza nadpłaty z wcześniejszego kwartału.',
    'payrollTaxes.agenciesTitle': 'Zobowiązania według urzędu',
    'payrollTaxes.noAgencies': 'Brak kont podatków płacowych: skonfiguruj płace szablonem us-payroll.',
    'payrollTaxes.col.agency': 'Urząd',
    'payrollTaxes.col.opening': 'Na początek',
    'payrollTaxes.col.accrued': 'Naliczone',
    'payrollTaxes.col.paid': 'Zapłacone lub skorygowane',
    'payrollTaxes.col.owed': 'Do zapłaty na koniec',
    'payrollTaxes.agency.irs941': 'IRS: Form 941 (potrącony podatek, Social Security, Medicare)',
    'payrollTaxes.agency.irs940': 'IRS: Form 940 (federalne bezrobocie, FUTA)',
    'payrollTaxes.agency.state': 'Stan: {code} (bezrobocie i potrącony podatek)',
    'payrollTaxes.agency.locality': 'Lokalnie: {code} (potrącony podatek)',
    'payrollTaxes.deposits': 'Wpłaty: {list}',
    'payrollTaxes.paidWhat': '„Zapłacone lub skorygowane” obejmuje wpłaty z konta bankowego lub kasy oraz korekty bez nich.',
    'payrollTaxes.read.form941': 'Form 941, kw. {quarter} {year}',
    'payrollTaxes.read.schedule': 'Harmonogram wpłat podatków płacowych, {year}',
    'payrollTaxes.read.scheduleQuarter': 'Harmonogram wpłat podatków płacowych, kw. {quarter} {year}',
    'payrollTaxes.read.liabilities': 'Podatki płacowe według urzędu',
    // issue 105 piece 105-7 (task f105): the Foundation page.
    'nav.foundation': 'Fundacja',
    'foundation.title': 'Fundacja',
    'foundation.intro':
      'Rok Twojej fundacji prywatnej: ile musi rozdysponować, wartości inwestycji na koniec miesięcy i jej granty.',
    'foundation.year': 'Rok obrotowy',
    'foundation.notThisYear':
      'W roku {year} ta firma nie jest fundacją prywatną; jest nią od {date}. Wybierz rok {firstYear} lub późniejszy.',
    'foundation.recordedByYou': 'Wpisane przez Ciebie, na podstawie „{source}”',
    'foundation.recordedBy': 'Wpisane przez {name}, na podstawie „{source}”',
    'foundation.dist.title': 'Minimalna dystrybucja',
    'foundation.dist.headline': 'Do rozdysponowania do {date}: {amount}',
    'foundation.dist.met':
      'Minimalna dystrybucja za {year} jest spełniona: do {date} nie trzeba już nic rozdysponować.',
    'foundation.dist.reason':
      '5% średniej wartości inwestycji i gotówki niewykorzystywanych na cele charytatywne: {mir}{tax}; minus kwota rozdysponowana w {year}, {distributed}.',
    'foundation.dist.reasonOwn':
      '5% średniej wartości inwestycji i gotówki niewykorzystywanych na cele charytatywne: {mir}{tax}; minus kwota rozdysponowana w {year} na kwotę za {year}, {distributed} (pierwsze {first} pokryło kwotę za {last}).',
    'foundation.dist.reasonCarried':
      '5% średniej wartości inwestycji i gotówki niewykorzystywanych na cele charytatywne: {mir}{tax}; minus kwota rozdysponowana w {year}, {distributed}; minus nadwyżka dystrybucji przeniesiona z wcześniejszych lat, {carried}.',
    'foundation.dist.reasonOwnCarried':
      '5% średniej wartości inwestycji i gotówki niewykorzystywanych na cele charytatywne: {mir}{tax}; minus kwota rozdysponowana w {year} na kwotę za {year}, {distributed} (pierwsze {first} pokryło kwotę za {last}); minus nadwyżka dystrybucji przeniesiona z wcześniejszych lat, {carried}.',
    'foundation.dist.shortYear':
      'Rok {year} jest krótszy ({days} dni), więc 5% liczy się za {days} z {ofYear} dni: {amount}.',
    'foundation.dist.yearInProgress':
      'Rok {year} jeszcze trwa: te kwoty opierają się na wartościach na koniec miesięcy do {month} i na tym, co dotąd rozdysponowano.',
    'foundation.dist.cantYet':
      'Minimalnej dystrybucji nie da się jeszcze obliczyć: {clauses}.',
    'foundation.dist.clause.noMonth':
      'żaden miesiąc roku {year} jeszcze się nie zakończył',
    'foundation.dist.clause.months': 'brakuje wartości za {months}',
    'foundation.dist.clause.allMonths':
      'brakuje wartości za każdy miesiąc roku {year}',
    'foundation.dist.clause.allMonthsSoFar':
      'brakuje wartości za wszystkie dotychczasowe miesiące roku {year}',
    'foundation.dist.clause.opening':
      'nie wiadomo, ile zostało nierozdysponowane w zeszłym roku',
    'foundation.dist.clause.previous':
      'minimalna dystrybucja za {last} nie jest jeszcze obliczona',
    'foundation.dist.clause.otherAssets':
      'nie są znane pozostałe aktywa (wiersz 1c)',
    'foundation.dist.clause.debt':
      'nie jest znany dług na zakup inwestycji (wiersz 2)',
    'foundation.dist.end.noMonth':
      'Da się ją obliczyć, gdy skończy się {month}.',
    'foundation.dist.end.previous':
      'Wybierz {last} w polu Rok obrotowy, aby zobaczyć, czego brakuje.',
    'foundation.dist.end.record': 'Właściciel wpisuje je poniżej.',
    'foundation.dist.end.recordOne': 'Właściciel wpisuje ją poniżej.',
    'foundation.dist.end.opening':
      'Poproś doradcę o zeszłoroczną kwotę; właściciel wpisuje ją poniżej.',
    'foundation.dist.end.openingMore':
      'Poproś doradcę o zeszłoroczną kwotę; właściciel wpisuje je poniżej.',
    'foundation.warn.due':
      'Minimalna dystrybucja za {year} jest wymagana do {date}: {amount}. Dotąd rozdysponowano: {distributed}; zostało: {left}.',
    'foundation.warn.late':
      'Minimalna dystrybucja za {year} nie została w pełni dokonana do {date}: {left} wciąż nie rozdysponowano. Od tej kwoty może zostać naliczony podatek 30%. Rozdysponuj tę kwotę jak najszybciej i porozmawiaj ze swoim amerykańskim doradcą podatkowym.',
    'foundation.warn.expiring':
      '{amount} nadwyżki dystrybucji z {year} nie można wykorzystać po tym roku.',
    'foundation.figures.title':
      'Formularz 990-PF: kwoty od doradcy podatkowego',
    'foundation.figures.lead':
      'Za {year}: kwoty, których nie ma w księgach. Podaje je doradca podatkowy; właściciel wpisuje je tutaj.',
    'foundation.figures.opening': 'Przeniesione z {last} na {year}',
    'foundation.figures.undistributed': 'Nierozdysponowany dochód z {last}',
    'foundation.figures.excess':
      'Nadwyżka dystrybucji (w formularzu: excess distributions carryover)',
    'foundation.figures.excessYear': 'Z roku {year}',
    'foundation.figures.fromBooks': 'Z danych Pacioli za {last}.',
    'foundation.figures.otherAssets': 'Pozostałe aktywa (wiersz 1c)',
    'foundation.figures.debt': 'Dług na zakup inwestycji (wiersz 2)',
    'foundation.figures.amount': 'Kwota',
    'foundation.figures.source': 'Skąd pochodzi',
    'foundation.figures.sourceExample':
      'Zestawienie doradcy do zeznania za {year}',
    'foundation.figures.confirm': 'Wpisz tę kwotę',
    'foundation.figures.recorded': '{amount} · {by}',
    'foundation.figures.saved': 'Wpisano za {year}: {label}, {amount}.',
    'foundation.figures.ownerRecords':
      'Te kwoty wpisuje właściciel, na podstawie danych od doradcy.',
    'foundation.figures.needAmount': 'Wpisz kwotę, np. 3200.00.',
    'foundation.figures.belowZero': 'Kwota nie może być mniejsza niż 0,00.',
    'foundation.figures.needSource': 'Podaj, skąd pochodzi.',
    'foundation.figures.reason': 'Kwoty do formularza 990-PF od doradcy',
    'foundation.values.title': 'Wartości inwestycji',
    'foundation.values.lead':
      'Wartość na koniec każdego miesiąca, z wyciągów depozytariusza. Do minimalnej dystrybucji potrzebna jest wartość z każdego miesiąca.',
    'foundation.values.gap':
      'Brak wpisanej wartości za {month}. Do minimalnej dystrybucji potrzebne są wartości z każdego miesiąca.',
    'foundation.values.nothingHeld':
      '{month}: na żadnym koncie inwestycyjnym nie było inwestycji, więc wartość nie jest potrzebna.',
    'foundation.values.record': 'Wpisz wartości',
    'foundation.values.change': 'Zmień wartości',
    'foundation.values.formTitle':
      'Wartości za {month} z wyciągu depozytariusza',
    'foundation.values.valueAt': 'Wartość na dzień {date}',
    'foundation.values.source': 'Skąd pochodzi',
    'foundation.values.sourceExample': 'Wyciąg depozytariusza A, styczeń 2026',
    'foundation.values.confirm': 'Wpisz te wartości',
    'foundation.values.cancel': 'Anuluj',
    'foundation.values.partly':
      'Wpisano {n}, zanim ta wartość została odrzucona:',
    'foundation.values.ownerRecords':
      'Wartości wpisuje właściciel, na podstawie wyciągów depozytariusza.',
    'foundation.values.needOne':
      'Wpisz wartość i jej źródło dla co najmniej jednego konta.',
    'foundation.values.needSource': 'Podaj źródło wartości dla {account}.',
    'foundation.values.needValue': 'Wpisz wartość dla {account}.',
    'foundation.values.notAmount': '{value} to nie kwota, np. 412000.00.',
    'foundation.values.belowZero': 'Wartość nie może być mniejsza niż 0,00.',
    'foundation.values.reason': 'Wartości inwestycji z wyciągu depozytariusza',
    'foundation.grants.title': 'Granty',
    'foundation.grants.lead': 'Wszystkie granty do dziś.',
    'foundation.grants.line':
      'Zatwierdzony {date} · {amount} · wypłacono {paid} · zostało {left}',
    'foundation.grants.reduced': 'zmniejszony o {amount}',
    'foundation.grants.waiting': '{amount} czeka na zatwierdzenie',
    'foundation.grants.awaiting':
      'Zatwierdzony przez zarząd {date} · {amount} · jeszcze nie liczony: zapis zobowiązania nie jest zaksięgowany',
    'foundation.grants.rejected':
      'Zatwierdzony przez zarząd {date} · {amount} · zapis zobowiązania odrzucono, więc nie jest liczony. Poproś agenta o usunięcie tego szkicu (to usuwa grant) i o ponowne przygotowanie grantu, jeśli decyzja zarządu nadal obowiązuje.',
    'foundation.grants.rejectedViewer':
      'Zatwierdzony przez zarząd {date} · {amount} · zapis zobowiązania odrzucono, więc nie jest liczony.',
    'foundation.grants.history': 'Historia',
    'foundation.grants.hideHistory': 'Ukryj historię',
    'foundation.grants.historyOf': 'Historia, {grantee}',
    'foundation.grants.hideHistoryOf': 'Ukryj historię, {grantee}',
    'foundation.grants.none':
      'Nie ma jeszcze grantów. Gdy zarząd zatwierdzi grant, poproś agenta o jego zapisanie; zapis zobowiązania trafi do Ciebie do zatwierdzenia.',
    'foundation.grants.noneViewer': 'Nie ma jeszcze grantów.',
    'foundation.entry.kind.commitment': 'Zobowiązanie',
    'foundation.entry.kind.payment': 'Płatność',
    'foundation.entry.kind.reduction': 'Zmniejszenie',
    'foundation.entry.state.posted': 'zaksięgowane',
    'foundation.entry.state.waiting': 'czeka na zatwierdzenie',
    'foundation.entry.state.cancelled': 'anulowane, nie liczone',
    'foundation.entry.state.recorded':
      'zapisane bez księgowania (nic nie zaksięgowano jako zobowiązanie)',
    'foundation.figures.otherAssetsHint.one':
      '{accounts} ma saldo. Doradca podatkowy decyduje, ile z niego wlicza się do minimum, a ile służy celom charytatywnym. Wpisz jego kwotę albo 0.',
    'foundation.figures.otherAssetsHint.few':
      '{accounts} mają salda. Doradca podatkowy decyduje, ile z nich wlicza się do minimum, a ile służy celom charytatywnym. Wpisz jego kwotę albo 0.',
    'foundation.figures.otherAssetsHint.many':
      '{accounts} mają salda. Doradca podatkowy decyduje, ile z nich wlicza się do minimum, a ile służy celom charytatywnym. Wpisz jego kwotę albo 0.',
    'foundation.figures.otherAssetsHint.other':
      '{accounts} mają salda. Doradca podatkowy decyduje, ile z nich wlicza się do minimum, a ile służy celom charytatywnym. Wpisz jego kwotę albo 0.',
    'foundation.figures.debtHint.one':
      '{accounts} ma saldo, więc nie wiadomo, jaki dług zaciągnięto na zakup inwestycji. Wpisz kwotę od doradcy albo 0, jeśli żadna jego część nie poszła na inwestycje.',
    'foundation.figures.debtHint.few':
      '{accounts} mają salda, więc nie wiadomo, jaki dług zaciągnięto na zakup inwestycji. Wpisz kwotę od doradcy albo 0, jeśli żadna ich część nie poszła na inwestycje.',
    'foundation.figures.debtHint.many':
      '{accounts} mają salda, więc nie wiadomo, jaki dług zaciągnięto na zakup inwestycji. Wpisz kwotę od doradcy albo 0, jeśli żadna ich część nie poszła na inwestycje.',
    'foundation.figures.debtHint.other':
      '{accounts} mają salda, więc nie wiadomo, jaki dług zaciągnięto na zakup inwestycji. Wpisz kwotę od doradcy albo 0, jeśli żadna ich część nie poszła na inwestycje.',
    'foundation.values.valued.one':
      '{month}: każde konto inwestycyjne ma wartość ({count} konto, {total}).',
    'foundation.values.valued.few':
      '{month}: każde konto inwestycyjne ma wartość ({count} konta, {total}).',
    'foundation.values.valued.many':
      '{month}: każde konto inwestycyjne ma wartość ({count} kont, {total}).',
    'foundation.values.valued.other':
      '{month}: każde konto inwestycyjne ma wartość ({count} konta, {total}).',
    'foundation.values.missingOne':
      '{month}: brak wartości dla {accounts}, które w tym miesiącu miało inwestycje.',
    'foundation.values.missingMany':
      '{month}: brak wartości dla {accounts}, które w tym miesiącu miały inwestycje.',
    'foundation.values.noBalance.one':
      '{accounts} nie miało salda w księgach w tym miesiącu, więc nie potrzebuje wartości.',
    'foundation.values.noBalance.few':
      '{accounts} nie miały salda w księgach w tym miesiącu, więc nie potrzebują wartości.',
    'foundation.values.noBalance.many':
      '{accounts} nie miały salda w księgach w tym miesiącu, więc nie potrzebują wartości.',
    'foundation.values.noBalance.other':
      '{accounts} nie miały salda w księgach w tym miesiącu, więc nie potrzebują wartości.',
    'foundation.values.saved.one': 'Wpisano na {date}: {count} wartość.',
    'foundation.values.saved.few': 'Wpisano na {date}: {count} wartości.',
    'foundation.values.saved.many': 'Wpisano na {date}: {count} wartości.',
    'foundation.values.saved.other': 'Wpisano na {date}: {count} wartości.',
    'foundation.grants.headline.one':
      '{count} grant: zatwierdzono {approved}, wypłacono {paid}, do wypłaty zostało {left}.',
    'foundation.grants.headline.few':
      '{count} granty: zatwierdzono {approved}, wypłacono {paid}, do wypłaty zostało {left}.',
    'foundation.grants.headline.many':
      '{count} grantów: zatwierdzono {approved}, wypłacono {paid}, do wypłaty zostało {left}.',
    'foundation.grants.headline.other':
      '{count} grantu: zatwierdzono {approved}, wypłacono {paid}, do wypłaty zostało {left}.',
    'foundation.grants.headlineReduced.one':
      '{count} grant: zatwierdzono {approved}, wypłacono {paid}, zmniejszono o {reduced}, do wypłaty zostało {left}.',
    'foundation.grants.headlineReduced.few':
      '{count} granty: zatwierdzono {approved}, wypłacono {paid}, zmniejszono o {reduced}, do wypłaty zostało {left}.',
    'foundation.grants.headlineReduced.many':
      '{count} grantów: zatwierdzono {approved}, wypłacono {paid}, zmniejszono o {reduced}, do wypłaty zostało {left}.',
    'foundation.grants.headlineReduced.other':
      '{count} grantu: zatwierdzono {approved}, wypłacono {paid}, zmniejszono o {reduced}, do wypłaty zostało {left}.',
    'foundation.grants.awaitingMore.one':
      '; jeszcze {count} grant czeka na zatwierdzenie zapisu zobowiązania, więc nie jest jeszcze liczony.',
    'foundation.grants.awaitingMore.few':
      '; jeszcze {count} granty czekają na zatwierdzenie zapisów zobowiązań, więc nie są jeszcze liczone.',
    'foundation.grants.awaitingMore.many':
      '; jeszcze {count} grantów czeka na zatwierdzenie zapisów zobowiązań, więc nie są jeszcze liczone.',
    'foundation.grants.awaitingMore.other':
      '; jeszcze {count} grantu czeka na zatwierdzenie zapisów zobowiązań, więc nie są jeszcze liczone.',
    'foundation.grants.onlyAwaiting.one':
      '{count} grant czeka na zatwierdzenie zapisu zobowiązania, więc nie jest jeszcze liczony.',
    'foundation.grants.onlyAwaiting.few':
      '{count} granty czekają na zatwierdzenie zapisów zobowiązań, więc nie są jeszcze liczone.',
    'foundation.grants.onlyAwaiting.many':
      '{count} grantów czeka na zatwierdzenie zapisów zobowiązań, więc nie są jeszcze liczone.',
    'foundation.grants.onlyAwaiting.other':
      '{count} grantu czeka na zatwierdzenie zapisów zobowiązań, więc nie są jeszcze liczone.',
    // PRODUCTUX-3 S2-1, S3-4, S4-1: rejected commitments, "Change this figure", the tax clause.
    'foundation.grants.rejectedMore.one':
      '; jeszcze {count} grant nie jest liczony, bo zapis zobowiązania odrzucono',
    'foundation.grants.rejectedMore.few':
      '; jeszcze {count} granty nie są liczone, bo zapisy zobowiązań odrzucono',
    'foundation.grants.rejectedMore.many':
      '; jeszcze {count} grantów nie jest liczonych, bo zapisy zobowiązań odrzucono',
    'foundation.grants.rejectedMore.other':
      '; jeszcze {count} grantu nie jest liczone, bo zapisy zobowiązań odrzucono',
    'foundation.grants.onlyRejected.one':
      '{count} grant nie jest liczony, bo zapis zobowiązania odrzucono.',
    'foundation.grants.onlyRejected.few':
      '{count} granty nie są liczone, bo zapisy zobowiązań odrzucono.',
    'foundation.grants.onlyRejected.many':
      '{count} grantów nie jest liczonych, bo zapisy zobowiązań odrzucono.',
    'foundation.grants.onlyRejected.other':
      '{count} grantu nie jest liczone, bo zapisy zobowiązań odrzucono.',
    'foundation.entry.state.rejected': 'odrzucone',
    'foundation.figures.change': 'Zmień tę kwotę',
    'foundation.dist.taxClause': '; minus podatek od dochodu netto z inwestycji, {tax}',
    // task k113 (issue 113 C7): a cooperative's owner pages.
    'coop.check.title':
      'Kontrole spółdzielni (wersja zapoznawcza)',
    'coop.check.intro':
      'Sprawdzone w chwili prośby o zatwierdzenie. Nie wstrzymują zatwierdzenia i nie są częścią tego, co podpisujesz: przeczytaj je przed decyzją.',
    'coop.check.status.listed':
      'Do sprawdzenia',
    'coop.check.status.clear':
      'W porządku',
    'coop.check.status.notChecked':
      'Niesprawdzone',
    'coop.check.rule':
      'Wietnamska ustawa o spółdzielniach z 2023 r., art. {articles}',
    'coop.check.name.memberCap':
      'Udział w kapitale: {party}',
    'coop.check.name.associatesCap':
      'Udział członków stowarzyszonych w kapitale',
    'coop.check.name.foreignCap':
      'Członkowie z inwestycją zagraniczną',
    'coop.check.name.art90':
      'Zwrot kapitału',
    'coop.check.name.transferRule':
      'Przeniesienie kapitału między członkami',
    'coop.check.name.indivisibleDisposal':
      'Majątek niepodzielny {asset}',
    'coop.kindIn.cooperative':
      'w spółdzielni',
    'coop.kindIn.union':
      'w związku spółdzielni',
    'coop.check.memberCap.above':
      '{party} miałby {percent} wniesionego kapitału, powyżej {limit}, które może mieć jeden członek {kind}.',
    'coop.check.memberCap.within':
      '{party} miałby {percent} wniesionego kapitału. Jeden członek może mieć najwyżej {limit}.',
    'coop.check.associatesCap.above':
      'Członkowie stowarzyszeni z kapitałem mieliby razem {percent}, powyżej {limit}, które mogą mieć razem.',
    'coop.check.associatesCap.within':
      'Członkowie stowarzyszeni z kapitałem mieliby razem {percent}. Razem mogą mieć najwyżej {limit}.',
    'coop.check.capEnding':
      'Kapitał statutowy obejmuje też kapitał zadeklarowany, a jeszcze niewpłacony, którego Pacioli nie zna: przed zatwierdzeniem sprawdź udział względem niego.',
    'coop.check.foreignCap':
      'Członkowie z inwestycją zagraniczną mogą mieć razem najwyżej {limit}. Pacioli nie zapisuje, którzy członkowie mają inwestycję zagraniczną, więc tego nie sprawdzono. Jeśli któryś członek ma inwestycję zagraniczną, poproś księgowego o sprawdzenie.',
    'coop.check.art90.lead':
      'Zatwierdź dopiero wtedy, gdy członek wypełnił swoje zobowiązania finansowe wobec spółdzielni.',
    'coop.check.art90.owes':
      'Na dzień {date} {party} nadal jest winien spółdzielni {amount} z niezapłaconych faktur i innych otwartych pozycji.',
    'coop.check.art90.owed':
      'Na dzień {date} spółdzielnia jest winna {party} {amount}.',
    'coop.check.art90.nothing':
      'Na dzień {date} między {party} a spółdzielnią nie ma otwartych pozycji na kontach należności i zobowiązań.',
    'coop.check.art90.only':
      'Pacioli widzi tylko te konta, więc o inne zobowiązania, np. pożyczkę, zapytaj księgowego.',
    'coop.check.transferRule':
      'Od {from} do {to}: zatwierdź tylko wtedy, gdy statut pozwala członkom przenosić kapitał między sobą. Pacioli nie znalazł w wietnamskiej ustawie o spółdzielniach z 2023 r. przepisu o przenoszeniu kapitału między członkami, więc zapytaj księgowego, jak to ująć.',
    'coop.check.indivisibleDisposal':
      'Sprzedaż lub likwidacja majątku niepodzielnego wymaga zgody Walnego Zgromadzenia (art. 88): zatwierdź tylko wtedy, gdy Walne Zgromadzenie ją wyraziło. Wpływy trafiają do funduszu niepodzielnego (art. 84).',
    'coop.check.indivisibleDisposal.notInFund':
      'Ten szkic księguje je na {account}, a nie w funduszu.',
    'coop.check.serverWords':
      'Słowami Pacioli po angielsku:',
    'field.memberTransaction':
      'Transakcja z',
    'coop.business.internal':
      'członkiem (wewnętrzna)',
    'coop.business.external':
      'innymi (zewnętrzna)',
    'mb.notMembers':
      'Liczone jako transakcje z innymi, mimo oznaczenia Z członkami, bo w dniach faktur nie byli to członkowie zwyczajni: {parties}. Faktury są wymienione na stronie podziału dochodu.',
    'nav.memberBusiness':
      'Transakcje z członkami',
    'mb.title':
      'Transakcje z członkami',
    'mb.preview':
      'Wersja zapoznawcza do czasu przejrzenia przez wietnamskiego księgowego. Z zaksięgowanych faktur sprzedaży i zakupu, według ich oznaczenia, przed podatkiem, w {currency}.',
    'mb.ratio':
      '{percent} przychodów to transakcje z członkami',
    'mb.noRevenue':
      'Brak przychodów w tym okresie, więc nie ma jeszcze udziału transakcji z członkami.',
    'mb.ratioCosts':
      '{percent} kosztów to transakcje z członkami',
    'mb.noCosts':
      'Brak kosztów w tym okresie, więc nie ma jeszcze udziału transakcji z członkami.',
    'mb.min':
      'Najniższy według statutu: {percent}.',
    'mb.noMin':
      'Statut nie określa najniższego udziału.',
    'mb.below':
      'Poniżej najniższego udziału transakcji z członkami według statutu ({min}). To uwaga, nie odmowa: powiedz o tym księgowemu.',
    'mb.col.side':
      'Faktury',
    'mb.col.internal':
      'Z członkami',
    'mb.col.external':
      'Z innymi',
    'mb.col.unmarked':
      'W tym nieoznaczone',
    'mb.col.total':
      'Razem',
    'mb.revenue':
      'Sprzedaż (przychody)',
    'mb.costs':
      'Zakupy (koszty)',
    'mb.unmarkedTitle':
      'Liczone jako transakcje z innymi, bo nie mają oznaczenia',
    'mb.unmarkedWhy':
      'Faktury sprzed wprowadzenia oznaczenia liczą się jako transakcje z innymi, tak jak stanowi ustawa, gdy obu rodzajów się nie rozdziela (wietnamska ustawa o spółdzielniach z 2023 r., art. 85).',
    'assets.indivisible':
      'Niepodzielny',
    'assets.cameFrom':
      'Pochodzenie: {source}',
    'assets.book.title':
      'Majątek niepodzielny i fundusz niepodzielny na dzień {date} (wersja zapoznawcza)',
    'assets.book.cameFrom':
      'Pochodzenie',
    'assets.book.assets':
      'Środki',
    'assets.book.cost':
      'Koszt',
    'assets.book.bookValue':
      'Wartość księgowa',
    'assets.book.total':
      'Cały majątek niepodzielny',
    'assets.book.none':
      'Nie ma jeszcze majątku niepodzielnego. Poproś agenta, by oznaczył środek jako niepodzielny.',
    'assets.book.noSource':
      'Nie podano pochodzenia',
    'assets.book.noSourceHelp':
      'Poproś agenta o uzupełnienie pochodzenia przy każdym środku.',
    'assets.book.funds':
      'Fundusze niepodzielne',
    'assets.book.fund':
      'Fundusz',
    'assets.book.balance':
      'Saldo',
    'assets.book.noFunds':
      'Statut nie oznacza żadnego funduszu jako niepodzielnego.',
    'assets.book.footer':
      'Nigdy nie dzielony między członków, dopóki spółdzielnia działa (wietnamska ustawa o spółdzielniach z 2023 r., art. 87).',
    'coop.source.stateLand':
      'Grunt przydzielony przez państwo bez opłat za użytkowanie',
    'coop.source.indivisibleFund':
      'Kupione lub zbudowane z funduszu niepodzielnego',
    'coop.source.stateSupport':
      'Wsparcie państwa',
    'coop.source.gift':
      'Darowizna',
    'coop.source.communityWorks':
      'Obiekty przekazane spółdzielni',
    'coop.source.charter':
      'Niepodzielny z mocy statutu',
    'coop.preview':
      'Pacioli prowadzi członków spółdzielni, ich kapitał, transakcje z członkami, majątek niepodzielny oraz roczny podział dochodu. Własne sprawozdania według okólnika 71/2024 pojawią się później. Dopóki nie przejrzy ich wietnamski księgowy, każda liczba jest wersją zapoznawczą.',
    'coop.charter.title':
      'Zasady statutu',
    'coop.charter.what':
      'Każda zmiana obowiązuje od swojej daty i jest zapisywana z informacją, kto o niej zdecydował.',
    'coop.charter.none':
      'Statut nie jest jeszcze zapisany. Zapisz jego zasady, aby Pacioli mógł sprawdzać fundusze i podział dochodu.',
    'coop.charter.inForce':
      'Obowiązuje od {date}: {kind}',
    'coop.kind.cooperative':
      'Spółdzielnia',
    'coop.kind.union':
      'Związek spółdzielni',
    'coop.charter.kind':
      'Rodzaj',
    'coop.charter.funds':
      'Fundusze',
    'coop.charter.fundName':
      'Nazwa',
    'coop.charter.fromMembers':
      'Udział w dochodzie od członków',
    'coop.charter.fromOthers':
      'Udział w dochodzie od innych',
    'coop.charter.indivisible':
      'Niepodzielny',
    'coop.charter.indivisibleHelp':
      'Nigdy nie dzielony między członków',
    'coop.charter.account':
      'Konto',
    'coop.charter.yes':
      'Tak',
    'coop.charter.no':
      'Nie',
    'coop.charter.noFunds':
      'Nie podano funduszy.',
    'coop.charter.useShare':
      'Część wypłacana według korzystania',
    'coop.charter.useShareHelp':
      'Z dochodu od członków pozostałego po funduszach: część wypłacana według tego, jak każdy członek korzysta z produktów i usług spółdzielni. Co najmniej 51%; reszta według kapitału.',
    'coop.charter.externalBasis':
      'Dochód od innych jest dzielony',
    'coop.charter.basis.capital':
      'według kapitału',
    'coop.charter.basis.use':
      'według korzystania',
    'coop.charter.useMeasure':
      'Korzystanie mierzy się według',
    'coop.charter.measure.sales':
      'Sprzedaży członkom',
    'coop.charter.measure.purchases':
      'Zakupów od członków',
    'coop.charter.minInternal':
      'Najniższy udział transakcji z członkami',
    'coop.charter.minInternalHelp':
      'Najniższy udział rocznych transakcji, które według statutu muszą być z członkami. Zostaw puste, jeśli go nie ma.',
    'coop.charter.minNone':
      'Nie określono',
    'coop.charter.decidedBy':
      'Zdecydował(a): {who}',
    'coop.charter.changes':
      'Zmiany',
    'coop.charter.changeFrom':
      'Od {date}',
    'coop.charter.record':
      'Zapisz zasady statutu',
    'coop.charter.recordChange':
      'Zapisz zmianę zasad',
    'coop.charter.from':
      'Obowiązuje od',
    'coop.charter.fromHelp':
      'Cały zestaw zasad obowiązuje od tego dnia. Jedna zmiana na dzień.',
    'coop.charter.addFund':
      'Dodaj fundusz',
    'coop.charter.removeFund':
      'Usuń',
    'coop.charter.removeFundOne':
      'Usuń fundusz {name}',
    'coop.charter.fundMissing':
      'Podaj nazwę funduszu.',
    'coop.charter.fundTwice':
      'Fundusz {name} podano dwa razy: podaj każdy fundusz raz.',
    'coop.charter.percentBad':
      'Procent od 0 do 100, najwyżej z dwoma miejscami po przecinku (np. 5 lub 12,5).',
    'coop.charter.dateMissing':
      'Wybierz dzień, od którego zasady obowiązują.',
    'coop.charter.save':
      'Zapisz zasady',
    'coop.charter.saved':
      'Zapisano zasady statutu od {date} (czynność {id}).',
    'coop.charter.withdraw':
      'Wycofaj tę zmianę',
    'coop.charter.withdrawWhat':
      'Ponownie obowiązują zasady z poprzedniej zmiany. Ta zmiana zostaje w historii, oznaczona jako wycofana.',
    'coop.charter.withdrawn':
      'Wycofano zmianę od {date} (czynność {id}).',
    'coop.withdrawSend':
      'Wycofaj',
    'coop.keep':
      'Zostaw',
    'coop.members.title':
      'Członkowie',
    'coop.members.what':
      'Przyjęcie członka to decyzja spółdzielni: zapisujesz ją tylko Ty, tutaj, z informacją, kto zdecydował i dlaczego. Kapitał pochodzi z zaksięgowanych zapisów na koncie kapitału członków.',
    'coop.members.none':
      'Nie ma jeszcze członków. Przyjęcie pierwszego dodaje konto kapitału członków.',
    'coop.members.member':
      'Członek',
    'coop.members.kind':
      'Rodzaj',
    'coop.members.since':
      'Od',
    'coop.members.capital':
      'Kapitał',
    'coop.members.share':
      'Udział',
    'coop.members.actions':
      'Działania',
    'coop.members.total':
      'Kapitał wniesiony na dzień {date}: {amount}',
    'coop.members.left':
      'Członkowie, którzy odeszli',
    'coop.members.leftLine':
      '{party}: członkostwo ustało {date}',
    'coop.members.leftHolds':
      '{party}: członkostwo ustało {date}, nadal ma {amount} kapitału członków',
    'coop.memberKind.official':
      'Członek zwyczajny',
    'coop.memberKind.associateCapital':
      'Członek stowarzyszony z kapitałem',
    'coop.memberKind.associate':
      'Członek stowarzyszony bez kapitału',
    'coop.members.changes':
      'Zmiany',
    'coop.members.change.kind':
      '{party}: {kind} od {date}',
    'coop.members.change.left':
      '{party}: członkostwo ustało {date}',
    'coop.members.decidedBy':
      'zdecydował(a): {who}',
    'coop.members.admit':
      'Przyjmij członka',
    'coop.members.changeKind':
      'Zmień rodzaj',
    'coop.members.changeKindOf':
      'Zmień rodzaj członka: {party}',
    'coop.members.leave':
      'Zapisz odejście',
    'coop.members.leaveOf':
      'Zapisz odejście: {party}',
    'coop.members.partyMissing':
      'Podaj nazwę członka, jako kontrahenta w księgach.',
    'coop.members.lastDay':
      'Ostatni dzień członkostwa',
    'coop.members.lastDayHelp':
      'Ich kapitał rozlicza się tego dnia; od następnego dnia nie są już członkami.',
    'coop.members.dateMissing':
      'Wybierz dzień.',
    'coop.members.afterLatest':
      'Wybierz dzień po {date}, dacie ostatniej zmiany: {party}. Aby ją poprawić, najpierw ją wycofaj.',
    'coop.members.save':
      'Zapisz',
    'coop.members.saved.admit':
      'Przyjęto: {party}, od {date}: {kind} (czynność {id}).',
    'coop.members.saved.change':
      '{party} od {date}: {kind} (czynność {id}).',
    'coop.members.saved.leave':
      'Zapisano odejście: {party}, z dniem {date} (czynność {id}).',
    'coop.members.withdraw':
      'Wycofaj',
    'coop.members.withdrawWhat':
      'Ponownie obowiązuje poprzednia zmiana członka. Ta zmiana zostaje w historii, oznaczona jako wycofana.',
    'coop.members.withdrawn':
      'Wycofano zmianę od {date}: {party} (czynność {id}).',
    'coop.members.account':
      'Kapitał członków jest na koncie {account}.',
    'setup.coopNote':
      'Wersja zapoznawcza. Pacioli prowadzi księgi spółdzielni na kontach okólnika 133, według przeczytanych dotąd zasad wietnamskiej ustawy o spółdzielniach z 2023 r.: statut, członkowie i ich kapitał, transakcje z członkami oraz majątek niepodzielny. Własnych kont i sprawozdań według okólnika 71/2024 nie ma jeszcze w Pacioli. Po konfiguracji zapisz statut w Ustawieniach, a członków przyjmij w Listach, na stronie Członkowie.',
    // task k113 (Product/UX PRODUCTUX-1): members page, one card.
    'coop.card.title':
      'Spółdzielnia (wersja zapoznawcza)',
    'coop.card.members':
      'Członkowie: {count} · wniesiony kapitał: {amount}',
    'coop.card.noMembers':
      'Brak członków: przyjmij ich na stronie Członkowie.',
    'nav.coopMembers':
      'Członkowie',
    'coop.members.viewerWhat':
      'Członkowie tak, jak zapisał ich właściciel. Kapitał pochodzi z zaksięgowanych zapisów na koncie kapitału członków.',
    'coop.members.filter':
      'Znajdź członka',
    'coop.members.noMatch':
      'Żaden członek nie ma w nazwie „{text}”.',
    'coop.members.totalOn':
      'Kapitał wniesiony na {date}',
    'coop.members.showAll':
      'Pokaż wszystkie zmiany ({count})',
    'coop.members.showLatest':
      'Pokaż tylko ostatnie ({count})',
    'coop.members.charterLink':
      'Statut w Ustawieniach',
    'coop.check.status.above':
      'Powyżej limitu',
    'coop.check.status.within':
      'W limicie',
    'coop.check.withinFold':
      'W limicie: {count}',
    'mb.unmarkedShowAll':
      'Pokaż wszystkie ({count})',
    'mb.unmarkedAct':
      'Zaksięgowana faktura nie może dostać oznaczenia, więc te faktury liczą się jako transakcje z innymi. Jeśli któraś była z członkiem, poproś agenta o korektę: fakturę korygującą i nową fakturę, która dostanie oznaczenie.',
    'nav.incomeDistribution':
      'Podział dochodu',
    'dist.title':
      'Podział dochodu',
    'dist.preview':
      'Wersja zapoznawcza do czasu przejrzenia przez wietnamskiego księgowego.',
    'dist.check.title':
      'Najpierw niech księgowy sprawdzi, co pochodzi od członków, a co od innych',
    'dist.check.fact':
      'Pacioli dzieli dochód roku według tego, czego dotyczyła każda kwota. Od dochodu od członków odejmuje się tylko koszty bezpośrednio związane z działalnością z członkami (dekret 113/2024, art. 20; od 1 lutego 2027 dekret 440/2026, art. 24). Księgowy nadal musi sprawdzić podział, zanim członkowie dostaną pieniądze lub kwoty trafią do urzędu skarbowego. Przepisy nie rozstrzygają poniższych kwestii, a odpowiedzi mogą zmienić kwoty funduszy i udziały poszczególnych członków:',
    'dist.check.point.management':
      'Koszty zarządu: czy przy podziale dochodu można je także rozdzielić między część od członków i od innych, i według jakiej podstawy? Pacioli stosuje podstawę podaną przez Ciebie.',
    'dist.check.point.produce':
      'Produkty kupione od członków i odsprzedane przez spółdzielnię: czy ten dochód pochodzi od członków, czy od innych? Pacioli liczy go jako dochód od innych, chyba że oznaczono go jako z członkami.',
    'dist.check.point.loss':
      'Strata na działalności z członkami albo z innymi: czy pokrywa ją dochód z drugiej części? Pacioli odejmuje ją od tego dochodu, więc nie wypłaca się więcej niż dochód roku.',
    'dist.check.point.tax':
      'Podatek dochodowy: ile przypada na dochód od członków, od innych i na dochód funduszu niepodzielnego? Pacioli stosuje kwoty podane przez Ciebie.',
    'dist.check.point.exempt':
      'Dochód tworzący fundusz niepodzielny jest zwolniony z podatku dochodowego (dekret 320/2025, art. 4). Jaka kwota jest zwolniona w tym roku? Pacioli jej nie oblicza, więc zapytaj księgowego, czy podatek w księgach to uwzględnia.',
    'dist.check.factNotSeparable':
      'Podano, że dochodu tego roku nie da się rozdzielić, więc wszystko poza własnym dochodem funduszu niepodzielnego liczy się jako dochód od innych (ustawa 17/2023, art. 85). Księgowy nadal musi to sprawdzić, zanim członkowie dostaną pieniądze lub kwoty trafią do urzędu skarbowego. Przepisy nie rozstrzygają poniższych kwestii:',
    'dist.check.postedOldSplit':
      '{entry} podzielono wcześniejszym sposobem Pacioli, więc jego kwoty różnią się od podanych tutaj; zapis pozostaje bez zmian, Pacioli nie proponuje korekty, a o dalszych krokach decyduje księgowy, zwłaszcza jeśli członkom już wypłacono pieniądze lub kwoty przekazano urzędowi skarbowemu.',
    'dist.check.page':
      'Nie zatwierdzaj podziału dochodu i nie przekazuj tych kwot urzędowi skarbowemu, zanim sprawdzi je księgowy.',
    'dist.check.approval':
      'Nie zatwierdzaj tego i nie przekazuj tych kwot urzędowi skarbowemu, zanim sprawdzi je księgowy. Jeśli podział jest błędny, odrzuć tę prośbę, popraw strony, podstawę lub podatek na stronie podziału dochodu i poproś agenta o nowy szkic. Jeśli Pacioli nadal nie daje podziału księgowego, poproś agenta, aby przygotował kwoty księgowego jako zwykły zapis księgowy. Księgowane kwoty musi wcześniej przyjąć walne zgromadzenie członków.',
    'dist.check.batch':
      'Nie zatwierdzaj tej partii i nie przekazuj tych kwot urzędowi skarbowemu, zanim księgowy sprawdzi {entry}. Jeśli podział jest błędny, odrzuć całą partię i poproś agenta, aby ponownie poprosił o zatwierdzenie pozostałych dokumentów bez tego zapisu. Popraw strony, podstawę lub podatek na stronie podziału dochodu i poproś agenta o nowy szkic podziału. Jeśli Pacioli nadal nie daje podziału księgowego, poproś agenta, aby przygotował kwoty księgowego jako zwykły zapis księgowy. Księgowane kwoty musi wcześniej przyjąć walne zgromadzenie członków.',
    'dist.check.approved':
      'Zapis jest zatwierdzony, ale jeszcze niezaksięgowany. Poproś agenta, aby go nie księgował, ani osobno, ani z partią, i nie przekazuj tych kwot urzędowi skarbowemu, zanim sprawdzi je księgowy. Jeśli podział jest błędny, popraw strony, podstawę lub podatek na stronie podziału dochodu. Gdy kwoty się zmienią, Pacioli odmówi zaksięgowania tego zapisu, a agent będzie mógł go odrzucić i przygotować nowy. Jeśli Pacioli nadal nie daje podziału księgowego, nie księguj tego zapisu i poproś agenta, aby przygotował kwoty księgowego jako zwykły zapis księgowy. Księgowane kwoty musi wcześniej przyjąć walne zgromadzenie członków.',
    'dist.check.posted':
      '{entry} jest już zaksięgowany. Niech księgowy sprawdzi jego podział, zanim na tej podstawie wypłacisz pieniądze członkom lub przekażesz te kwoty urzędowi skarbowemu.',
    'dist.check.own':
      'Jeśli kwoty księgowego są już zaksięgowane zwykłym zapisem, ten rok jest gotowy. Wskaż ten zapis, aby Pacioli nie przygotował ani nie zaksięgował kolejnego i nie przypisał członkom pieniędzy dwa razy.',
    'dist.check.done':
      'Jeśli kwoty księgowego za rok {year} są już zaksięgowane zwykłym zapisem, ten rok jest gotowy. Nie zatwierdzaj i nie księguj tego zapisu: członkom przypisano by pieniądze dwa razy. Wskaż tamten zapis na stronie podziału dochodu, a Pacioli odrzuci ten.',
    'dist.year':
      'Rok obrotowy',
    'dist.yearOption':
      '{year} ({from} – {to})',
    'dist.inProgress':
      'Rok {year} jeszcze się nie skończył, więc te liczby mogą się jeszcze zmienić.',
    'dist.entries':
      'Zapis podziału za rok',
    'dist.entry.none':
      'Jeszcze nie przygotowany. Agent przygotowuje go jako jeden zapis księgowy, który zostanie zaksięgowany dopiero po zatwierdzeniu.',
    'dist.entry.current':
      'Szkic {entry} z dnia {date} zgadza się z poniższymi liczbami.',
    'dist.entry.posted':
      'Zaksięgowano jako {entry} z dnia {date}.',
    'dist.entry.postedMoved':
      'Zaksięgowano jako {entry} z dnia {date}. Od tego czasu księgi się zmieniły: {fact}. Zaksięgowany zapis pozostaje bez zmian.',
    'dist.entry.stale':
      'Szkic {entry} z dnia {date} nie zgadza się już z księgami: {fact}. Jego zaksięgowanie zostałoby odrzucone.',
    'dist.entry.stalePosted':
      'Szkicu {entry} nie można zaksięgować: podział za rok {year} jest już zaksięgowany ({entries}).',
    'dist.entry.staleRefused':
      'Szkicu {entry} nie można zaksięgować: {reason}',
    'dist.entry.approval':
      'Zatwierdzenie {id}',
    'dist.entry.noApproval':
      'Jeszcze nie poproszono o zatwierdzenie.',
    'dist.wayOut.RejectAgain':
      'Odrzuć jego zatwierdzenie; agent przygotuje go ponownie.',
    'dist.wayOut.RejectReplaced':
      'Odrzuć jego zatwierdzenie; jego miejsce zajmuje zapis powyżej.',
    'dist.wayOut.RejectOnly':
      'Odrzuć jego zatwierdzenie; agent go usunie.',
    'dist.wayOut.DiscardAgain':
      'Agent usunie go i przygotuje ponownie.',
    'dist.wayOut.DiscardReplaced':
      'Agent go usunie; jego miejsce zajmuje zapis powyżej.',
    'dist.wayOut.DiscardOnly':
      'Agent go usunie.',
    'dist.wayOut.ApprovedAgain':
      'Aby go usunąć, agent próbuje go zaksięgować, Pacioli odmawia, a wtedy agent go usuwa i przygotowuje ponownie.',
    'dist.wayOut.ApprovedReplaced':
      'Aby go usunąć, agent próbuje go zaksięgować, Pacioli odmawia, a wtedy agent go usuwa; jego miejsce zajmuje zapis powyżej.',
    'dist.wayOut.ApprovedOnly':
      'Aby go usunąć, agent próbuje go zaksięgować, Pacioli odmawia, a wtedy agent go usuwa.',
    'dist.fact.income':
      'dochód roku po opodatkowaniu wynosi teraz {now}, a nie {was}',
    'dist.fact.share':
      '{name}: udział wynosi teraz {now}, a nie {was}',
    'dist.fact.rows':
      'zawiera wiersze spoza podziału ({accounts})',
    'dist.refusal.loss':
      'Rok {year} kończy się stratą {amount}, więc nie ma czego dzielić. Strata przechodzi na kolejny rok (Ustawa o spółdzielniach 2023, art. 89).',
    'dist.refusal.nothing':
      'Rok {year} kończy się bez dochodu po opodatkowaniu, więc nie ma czego dzielić.',
    'dist.refusal.noCharter':
      'Do {date}, ostatniego dnia roku {year}, nie zapisano statutu, więc fundusze i udziały nie są znane.',
    'dist.refusal.noBasis':
      'W roku {year} żaden członek nie korzystał z usług spółdzielni na fakturach oznaczonych Z członkami ani nie miał kapitału, więc nie ma komu dzielić.',
    'dist.refusal.charterLink':
      'Zapisz zasady statutu w Ustawieniach',
    'dist.heading':
      'Dochód po opodatkowaniu za rok {year}: {amount}',
    'dist.split':
      'Od członków {members} · od innych {others}',
    'dist.splitFund':
      'Od członków {members} · od innych {others} · własny dochód funduszu niepodzielnego {fund}',
    'dist.basis':
      'Przed podatkiem dochodowym: członkowie {members}, inni {others}, fundusz niepodzielny {fund}. Podatek dochodowy: {tax}. Koszty zarządu i inne koszty wspólne, {shared}, są już odjęte.',
    'dist.refusal.notKnown':
      'Dochodu za {year} nie można jeszcze podzielić: Pacioli nie wie o każdej kwocie, czy pochodzi od członków, od innych, czy należy do funduszu niepodzielnego. Właściciel określa to z księgowym.',
    // Issue 265 step 5: what the owner still has to say, and has said.
    'dist.q.title':
      'Dochodu za {year} nie można jeszcze podzielić',
    'dist.q.count':
      'Do odpowiedzi pozostało: {count}. Zanim odpowiesz, zapytaj księgowego.',
    'dist.q.ownerOnly':
      'Na te pytania odpowiada właściciel.',
    'dist.q.record': 'Zapisz',
    'dist.q.choose': 'Wybierz',
    'dist.q.missing':
      'Uzupełnij to pole.',
    'dist.q.recorded': 'Zapisano.',
    'dist.q.done':
      'Nic już nie wstrzymuje podziału: dochód za {year} jest podzielony.',
    'dist.q.doneInterest':
      'Poniżej jest jeszcze jedno pytanie, o odsetki. Odpowiedz, zanim powstanie szkic podziału.',
    'dist.q.lastReason':
      'Użyj poprzedniego powodu: „{reason}”',
    'dist.q.takenBack': 'Wycofano.',
    'dist.q.same':
      'Nic się nie zmieniło: to było już zapisane.',
    'dist.q.reaches.posted':
      'Liczy się to także w roku {year}, którego podział jest już zaksięgowany ({entry}). Ten zapis pozostaje bez zmian. Zapytaj księgowego, czy wymaga korekty, zwłaszcza jeśli członkom już wypłacono pieniądze.',
    'dist.q.reaches.draft':
      'Jeśli szkic {entry} za {year} przestał się zgadzać, Pacioli odmówi jego zaksięgowania, a ta strona, w roku {year}, pokaże, co z nim zrobić.',
    'dist.q.closed.posted':
      'Podział za {year} jest już zaksięgowany ({entry}), więc odpowiedzi dotyczących tylko tego roku nie można zmienić. Zapis pozostaje bez zmian. Jeśli któraś odpowiedź była błędna, zapytaj księgowego, co zrobić, zwłaszcza jeśli członkom już wypłacono pieniądze.',
    'dist.q.closed.named':
      'Zapis {entry} został przez Ciebie wskazany jako podział za {year}, więc odpowiedzi dotyczących tylko tego roku nie można zmienić. Jeśli któraś odpowiedź była błędna, zapytaj księgowego, co zrobić. Wycofaj wskazanie tylko wtedy, gdy {entry} nie był podziałem: w przeciwnym razie Pacioli może przygotować kolejny, a kwoty zostałyby przypisane członkom dwa razy.',
    'dist.q.moved':
      'Kwoty za ten rok zmieniły się od Twojej odpowiedzi z {date}. Sprawdź odpowiedź i zapisz ją ponownie.',
    'dist.q.costsToo':
      'Jeśli to nie jest działalność z członkami, jej koszty też nią nie są (dekret 113/2024, art. 20; od 1 lutego 2027 dekret 440/2026, art. 24). Sprawdź także ich oznaczenia.',
    'dist.q.block.agreements':
      'Pisemne umowy z członkami ({count})',
    'dist.q.block.lines':
      'Czego dotyczyły te kwoty ({count})',
    'dist.q.block.management': 'Koszty zarządu',
    'dist.q.block.tax': 'Podatek dochodowy',
    'dist.q.agreements.why':
      'Działalność z członkiem liczy się jako działalność z członkami tylko wtedy, gdy w jej dniu obowiązuje pisemna umowa (ustawa 17/2023, art. 4). W Pacioli nie zapisano żadnej umowy z tymi członkami.',
    'dist.q.agreements.only':
      'Zapisz tylko umowę, którą masz na piśmie, z datami w niej podanymi. Jeśli podpisano ją po działalności, którą ma obejmować, najpierw zapytaj księgowego.',
    'dist.q.agreements.business':
      'Dokumenty: {count} · {amount} · od {first} do {last}',
    'dist.q.agreements.by':
      'według faktury {name} z {date}',
    'dist.q.agreements.kind':
      'Co jest na piśmie z: {name}?',
    'dist.q.agreements.kindIn':
      'Co jest na piśmie z: {name}, za rok {year}?',
    'dist.q.agreements.written':
      'Pisemna umowa',
    'dist.q.agreements.none':
      'W {year} nic na piśmie',
    'dist.q.agreements.noneWhat':
      'Działalność z: {name} w {year} liczy się wtedy jako działalność z innymi i nie wchodzi do korzystania tego członka ze spółdzielni.',
    'dist.q.agreements.began':
      'Początek umowy',
    'dist.q.agreements.ended':
      'Koniec umowy (puste: nadal obowiązuje)',
    'dist.q.agreements.order':
      'Umowa nie może zakończyć się przed swoim początkiem.',
    'dist.q.lines.account':
      '{account} · liczba kwot: {count} · {amount}',
    'dist.q.lines.all':
      'To samo dla wszystkich',
    'dist.q.lines.what':
      'Czego dotyczył dokument {name}?',
    'dist.q.lines.returned':
      'Odpowiedź dla oryginału obejmuje też jego zwrot {name}.',
    'dist.q.lines.none':
      'Pacioli nie może przyjąć jednej odpowiedzi dla tej kwoty. Zapytaj księgowego, jak ją ująć, i poproś agenta o poprawkę.',
    'dist.q.lines.whole':
      'Ta odpowiedź obejmuje całe konto {account} w tym roku.',
    'dist.q.lines.as':
      'Kogo wskazujesz?',
    'dist.q.lines.member': 'Członek',
    'dist.q.lines.household':
      'Członek, którego gospodarstwa domowego to dotyczyło',
    'dist.q.lines.shared':
      'Dzielone tak jak koszty zarządu',
    'dist.q.lines.missing':
      'Odpowiedz przynajmniej na jedną kwotę.',
    'dist.q.lines.record':
      'Zapisz te odpowiedzi ({count})',
    'dist.q.why.mark':
      'Ten koszt wymaga podania celu: samo konto tego nie wskazuje.',
    'dist.q.why.confirm':
      'Na tym koncie mogą być różne rodzaje przychodów lub kosztów. Podaj, czego dotyczyła ta kwota.',
    'dist.q.why.nobody':
      'Ten przychód oznaczono jako przychód od członków, ale nie wskazano członka. Podaj, od którego członka pochodzi, albo wybierz działalność z innymi.',
    'dist.q.why.several':
      'Ten przychód oznaczono jako przychód od członków, ale zapis dotyczy kilku kontrahentów i nie wszyscy liczą się jako członkowie z umową. Poproś agenta o anulowanie tego zapisu i wprowadzenie go ponownie, osobno dla każdego kontrahenta, albo wybierz działalność z innymi.',
    'dist.q.why.sale':
      'Pacioli nie znajduje faktury na te towary, więc nie wie, kto je kupił.',
    'dist.q.why.loss':
      'Składnik majątku niepodzielnego sprzedano ze stratą. Znane Pacioli przepisy przekazują funduszowi niepodzielnemu tylko zysk i nie mówią, kto ponosi stratę. Zapytaj księgowego.',
    'dist.q.why.lines':
      'Pacioli nie może dopasować tej kwoty do wierszy dokumentu.',
    'dist.q.why.interest':
      'Według Twojej odpowiedzi część odsetek z tego roku należy do funduszu niepodzielnego. Wskaż, która.',
    'dist.q.share.open':
      'Dziel to konto tak jak koszty zarządu',
    'dist.q.share.what':
      'Okólnik wymienia tylko konto 642. Dziel {account} w ten sam sposób tylko wtedy, gdy tak powie księgowy. Obejmuje to całe konto w tym roku, oprócz wierszy, dla których podano cel.',
    'dist.q.management.why':
      'Koszty zarządu (konto 642, także koszty sprzedaży): przepisy nie mówią, według jakiej podstawy je dzielić ani czy wolno je dzielić przy podziale dochodu. Jaką część ponoszą członkowie? Zapytaj księgowego.',
    'dist.q.management.part':
      'Część członków',
    'dist.q.management.whole':
      'Z całości',
    'dist.q.management.revenue':
      'Przychody roku w księgach: {amount}.',
    'dist.q.management.shares':
      'Członkowie ponoszą {members}, inni {others}.',
    'dist.q.management.bad':
      'Wpisz dwie liczby całkowite, pierwszą nie większą niż druga.',
    'dist.q.management.words':
      'Podstawa Twoimi słowami, na przykład „według przychodów”',
    'dist.q.tax.why':
      'Jaka część podatku dochodowego za ten rok przypada na dochód od członków, od innych i na dochód funduszu niepodzielnego? Pacioli tego nie oblicza. Wpisz 0 tam, gdzie nic nie przypada.',
    'dist.q.tax.members': 'Dochód od członków',
    'dist.q.tax.others': 'Dochód od innych',
    'dist.q.tax.fund': 'Fundusz niepodzielny',
    'dist.q.tax.bad': 'Wpisz kwotę.',
    'dist.q.tax.sum':
      'Suma tych części to {sum}, a nie {tax}.',
    'dist.q.tax.fits':
      'Suma tych części to {tax}, tyle co podatek dochodowy za ten rok.',
    'dist.q.notSeparable.open':
      'Nie da się rozdzielić tego roku?',
    'dist.q.notSeparable.what':
      'Jeśli księgi nie pozwalają odróżnić dochodu od członków od dochodu od innych, całość liczy się jako dochód od innych, oprócz własnego dochodu funduszu niepodzielnego (ustawa 17/2023, art. 85). Dochód od członków wynosi wtedy 0, a członkowie otrzymują wypłaty z części innych, zgodnie ze statutem. Urząd skarbowy i państwo na podstawie tego rozdzielenia decydują o ulgach podatkowych i wsparciu, więc zapytaj księgowego, co możesz stracić. Nadal trzeba odpowiedzieć na pytania o podatek dochodowy, o to, co może należeć do funduszu niepodzielnego, i, jeśli statut przewiduje wypłaty według korzystania, o pisemne umowy z członkami.',
    'dist.q.notSeparable.record':
      'Nie da się rozdzielić',
    'dist.q.interest.ask':
      'Czy część odsetek z tego roku ({amount}) pochodzi z oszczędności funduszu niepodzielnego?',
    'dist.q.interest.what':
      'To pytanie nie wstrzymuje podziału. Dopóki nie odpowiesz, żadna część odsetek nie liczy się jako dochód funduszu niepodzielnego. Odpowiedz, zanim powstanie szkic podziału: potem ta strona już o to nie pyta.',
    'dist.q.interest.yes':
      'Tak. Pacioli zapyta potem, które wiersze.',
    'dist.q.interest.no': 'Nie',
    'dist.a.title':
      'Twoje odpowiedzi ({count})',
    'dist.a.whoWhen':
      '{by}, dnia {at}: {reason}',
    'dist.a.who': 'Zapis: {by}: {reason}',
    'dist.a.takeBack': 'Wycofaj',
    'dist.a.takeBackOf':
      'Wycofaj: {answer}',
    'dist.a.takeBackPosted':
      'Podział za {year} jest już zaksięgowany, więc ta strona nie zapyta o to ponownie.',
    'dist.a.nothing':
      'W {year} nic na piśmie z: {name}',
    'dist.a.agreement':
      'Pisemna umowa z: {name}, od {began}, nadal obowiązuje',
    'dist.a.agreementTo':
      'Pisemna umowa z: {name}, od {began} do {ended}',
    'dist.a.mark':
      '{document}, konto {account}, {amount}: {purpose}',
    'dist.a.markMember':
      '{document}, konto {account}, {amount}: {purpose} (członek: {name})',
    'dist.a.markHousehold':
      '{document}, konto {account}, {amount}: {purpose} (gospodarstwo domowe członka: {name})',
    'dist.a.unreadable':
      'Pacioli nie może odczytać tej odpowiedzi za {year}, więc się nie liczy.',
    'dist.a.tax':
      'Podatek dochodowy: członkowie {members}, inni {others}, fundusz niepodzielny {fund}',
    'dist.a.management':
      'Koszty zarządu: członkowie ponoszą {a} z {b} ({words})',
    'dist.a.list':
      'Konta przypisane do jednej strony: {accounts}',
    'dist.a.notSeparable':
      'Dochodu za {year} nie da się rozdzielić',
    'dist.a.interestYes':
      'Część odsetek z tego roku należy do funduszu niepodzielnego',
    'dist.a.interestNo':
      'Żadna część odsetek z tego roku nie należy do funduszu niepodzielnego',
    'dist.monthEnd.needs':
      'Podział dochodu za {year} wymaga jeszcze odpowiedzi: {count}. Nie wstrzymuje to zamknięcia.',
    'dist.monthEnd.link': 'Odpowiedz',
    'coop.members.agreement':
      'Pisemna umowa: {agreements}',
    'dist.refusal.splitCorrected':
      'Podział Pacioli między członków, innych i fundusz niepodzielny został od tego czasu poprawiony, a dochodu za {year} nie można jeszcze podzielić: nie każda kwota ma swoją stronę.',
    'dist.refusal.noFund':
      'W {year} jest dochód funduszu niepodzielnego, a statut nie wskazuje takiego funduszu, do którego miałby trafić.',
    'dist.funds':
      'Fundusze',
    'dist.col.fund':
      'Fundusz',
    'dist.col.ownIncome':
      'Własny dochód',
    'dist.col.fromMembers':
      'Od członków',
    'dist.col.fromOthers':
      'Od innych',
    'dist.col.amount':
      'Kwota',
    'dist.indivisible':
      'Niepodzielny',
    'dist.fundsTotal':
      'Fundusze razem',
    'dist.leftMembers':
      'Dochód od członków po funduszach: {total} minus {funds} daje {left}.',
    'dist.membersSplit':
      '{useShare} dzieli się według korzystania ({byUse}), a {capShare} według kapitału ({byCapital}). Wkład pracy nie jest liczony.',
    'dist.leftOthers':
      'Dochód od innych po funduszach: {total} minus {funds} daje {left}.',
    'dist.othersByUse':
      'Dzieli się według korzystania, zgodnie ze statutem.',
    'dist.othersByCapital':
      'Dzieli się według kapitału, zgodnie ze statutem.',
    'dist.fb.MEMBERS_NO_INCOME':
      'Transakcje z członkami przyniosły w tym roku stratę, więc nic nie jest wypłacane jako dochód od członków, a stratę pokrywa dochód od innych.',
    'dist.fb.OTHERS_NO_INCOME':
      'Transakcje z innymi przyniosły w tym roku stratę, więc nic nie jest wypłacane jako dochód od innych, a stratę pokrywa dochód od członków. Fundusz niepodzielny pokrywa tylko to, na co nie wystarcza dochód od członków.',
    'dist.fact.split':
      'podział Pacioli między członków, innych i fundusz niepodzielny został od tego czasu poprawiony',
    'dist.fact.membership':
      'transakcje z {parties} liczą się teraz jako transakcje z innymi, bo w dniach faktur nie byli to członkowie zwyczajni',
    'dist.entry.staleSplit':
      'Szkic {entry} z dnia {date} nie zgadza się już z podziałem dochodu między członków i innych: {fact}. Jego zaksięgowanie zostałoby odrzucone.',
    'dist.entry.postedSplit':
      'Zaksięgowano jako {entry} z dnia {date}. Od tego czasu zmienił się podział dochodu między członków i innych: {fact}. Zaksięgowany zapis pozostaje bez zmian.',
    'dist.differs.title':
      'Czym zaksięgowany zapis różni się od obecnych liczb',
    'dist.differs.who':
      'Fundusz lub członek',
    'dist.differs.was':
      'Zaksięgowano',
    'dist.differs.now':
      'Obecnie',
    'dist.entry.postedNotKnown':
      'Zaksięgowano jako {entry} z dnia {date}. Pacioli nie może stwierdzić, czy zapis zgadza się z podziałem dochodu między członków, innych i fundusz niepodzielny, bo nie każda kwota za {year} jest jeszcze przypisana. Zaksięgowany zapis pozostaje bez zmian.',
    'dist.approval.staleSplit':
      'Ten podział dochodu nie zgadza się już z podziałem między członków i innych: {fact}. Jego zaksięgowanie zostałoby odrzucone, więc nie można go zatwierdzić.',
    'dist.approval.staleSplitApproved':
      'Ten podział dochodu nie zgadza się już z podziałem między członków i innych: {fact}.',
    'dist.notCounted.party':
      '{party}: {invoices}. W rejestrze członków: {membership}.',
    'dist.notCounted.invoice':
      '{name} z dnia {date}, {amount}',
    'dist.notCounted.rest':
      'oraz inne ({count}), {amount}',
    'dist.notCounted.since':
      '{kind} od {date}',
    'dist.notCounted.left':
      'ostatni dzień członkostwa {date}',
    'dist.notCounted.never':
      'brak wpisu o członkostwie',
    'dist.notCounted.fix':
      'Jeśli rejestr jest błędny, na przykład data przystąpienia jest zbyt późna, popraw go tam.',
    'dist.notCounted.link':
      'Otwórz rejestr członków',
    'dist.named.who':
      'Zapisane przez: {by}. Powód: {reason}',
    'dist.named.none':
      'Możesz go tu wskazać, gdy będzie zaksięgowany, z datą po końcu roku, i zdejmie dochód z konta 421. Jeśli ma datę w ciągu roku, zapytaj księgowego, czy był to tylko zapis tymczasowy.',
    'dist.named.name':
      'Wskaż zapis za ten rok',
    'dist.named.entry':
      'Który zapis był podziałem dochodu za ten rok?',
    'dist.named.choose':
      'Wybierz zapis',
    'dist.named.option':
      '{entry} · {date} · {amount} · na {to}',
    'dist.named.optionLate':
      '{entry} · {date} · {amount} · na {to} · ponad rok po końcu roku',
    'dist.named.several':
      'Jeśli podział zaksięgowano kilkoma zapisami, wybierz ten, który przypisuje pieniądze członkom.',
    'dist.named.entryMissing':
      'Wybierz zapis.',
    'dist.named.save':
      'To był podział dochodu',
    'dist.named.saved':
      'Zapisano: {entry} to podział dochodu za rok {year}. Pacioli nie przygotuje ani nie zaksięguje innego za ten rok.',
    'dist.named.withdraw':
      'Wycofaj to',
    'dist.named.withdrawWhat':
      'Zapis pozostaje zaksięgowany, ale nie liczy się już jako podział dochodu za rok {year}, więc Pacioli może przygotować nowy.',
    'dist.named.withdrawn':
      'Wycofano: {entry} nie liczy się już jako podział dochodu za rok {year}. Pozostaje zaksięgowany.',
    'dist.check.named':
      '{entry} to podział dochodu za ten rok, według kwot księgowego. Kwoty poniżej wyliczył Pacioli i mogą się różnić. Nie wypłacaj według nich pieniędzy członkom i nie przekazuj ich urzędowi skarbowemu.',
    'dist.entry.named':
      '{entry} z dnia {date} to podział dochodu za ten rok. To zwykły zapis księgowy, a nie szkic Pacioli.',
    'coop.refusal.DISTRIBUTION_ENTRY_UNFIT':
      '{entry} nie może być podziałem dochodu za ten rok. Musi to być zaksięgowany zapis z datą po {date}, który zdejmuje dochód z konta 421 i nie jest zapisem zamknięcia.',
    'coop.refusal.DISTRIBUTION_ENTRY_OTHER_YEAR':
      '{entry} jest już zapisany jako podział dochodu za rok {year}. Najpierw to wycofaj.',
    'coop.refusal.DISTRIBUTION_POSTED':
      'Podział dochodu za ten rok jest już zaksięgowany ({entries}).',
    'dist.fb.OUTSIDE_AGREEMENT':
      'Transakcje na {amount} przed podatkiem są oznaczone Z członkami, ale pisemna umowa członka nie obejmuje ich dat. Liczą się jako transakcje z innymi (art. 4).',
    'dist.notInUse':
      'Ten przychód liczy się jako przychód od członków, ale nie w ich korzystaniu ze spółdzielni: Pacioli liczy korzystanie na podstawie faktur. Zapytaj księgowego, czy statut uwzględnia ten przychód.',
    'dist.outsideAgreement.party':
      '{party}: {invoices}. Pisemna umowa: {agreements}.',
    'dist.outsideAgreement.from':
      'od {began}',
    'dist.outsideAgreement.fromTo':
      'od {began} do {ended}',
    'dist.outsideAgreement.nothing':
      'w {year} nic na piśmie',
    'dist.fb.NOT_MEMBER_THAT_DAY':
      'Transakcje na {amount} przed podatkiem są oznaczone Z członkami, ale klient, dostawca lub wskazany członek nie był tego dnia członkiem zwyczajnym. Liczą się jako transakcje z innymi (art. 4).',
    'dist.fb.NO_MEMBER_SALES':
      'W tym roku żadna sprzedaż nie jest oznaczona Z członkami, więc cały dochód liczy się jako od innych (art. 85).',
    'dist.fb.NO_USE':
      'W tym roku nie zapisano korzystania żadnego członka, więc całość dzieli się według kapitału ({byCapital}).',
    'dist.fb.NO_CAPITAL':
      'W tym roku żaden członek nie miał kapitału, więc całość dzieli się według korzystania ({byUse}).',
    'dist.fb.OTHERS_BY_USE':
      'Statut dzieli go według kapitału, ale w tym roku żaden członek nie miał kapitału, więc dzieli się według korzystania.',
    'dist.fb.OTHERS_BY_CAPITAL':
      'Statut dzieli go według korzystania, ale w tym roku nie zapisano korzystania żadnego członka, więc dzieli się według kapitału.',
    'dist.fb.UNNAMED_CAPITAL':
      'Konto kapitału członków ma {amount} w wierszach bez członka; nie wchodzi to do niczyich dni-kapitału.',
    'dist.members':
      'Udziały członków',
    'dist.col.member':
      'Członek',
    'dist.col.byUse':
      'Według korzystania',
    'dist.col.byCapital':
      'Według kapitału',
    'dist.col.total':
      'Razem',
    'dist.useBasis':
      'korzystanie {use} · {percent}',
    'dist.capBasis':
      '{percent} dni-kapitału',
    'dist.capitalDays':
      'Dni-kapitału to posiadany kapitał × liczba dni posiadania.',
    'dist.rowsTotal':
      'Pokazani członkowie',
    'dist.allMembers':
      'Wszyscy członkowie',
    'dist.byCapitalParts':
      '{members} z dochodu od członków, {others} od innych',
    'dist.footer':
      'Fundusze {funds} i członkowie {members} dają razem {total}, dochód roku po opodatkowaniu.',
    'dist.showAll':
      'Pokaż wszystkich członków ({count})',
    'dist.showFirst': 'Pokaż tylko pierwszych {count}',
    'dist.kindLeft':
      'Wystąpił',
    'dist.approval.stale':
      'Ten podział dochodu nie zgadza się już z księgami: {fact}. Jego zaksięgowanie zostałoby odrzucone, więc nie można go zatwierdzić.',
    'dist.approval.stalePosted':
      'Podział za rok {year} jest już zaksięgowany ({entries}), więc tego szkicu nie można zaksięgować ani zatwierdzić.',
    'dist.approval.staleRefused':
      'Tego szkicu nie można zaksięgować, więc nie można go zatwierdzić: {reason}',
    'dist.approval.wayOutAgain':
      'Odrzuć go; agent przygotuje go ponownie.',
    'dist.approval.wayOutDiscard':
      'Odrzuć go; agent go usunie.',
    'dist.approval.wayOutReplaced':
      'Odrzuć go; szkic {entry} jest już zgodny z księgami i go zastępuje.',
    'dist.approval.replacedLink': 'Zatwierdzenie {id}',
    'dist.approval.title':
      'Ten podział jest nieaktualny.',
    'dist.approval.link':
      'Zobacz podział dochodu za rok {year}',
    'block.distributionStale':
      'podział dochodu jest nieaktualny',
    // task g113 (issue 113 follow-ups; plan team/task/g113/plan.md).
    'dist.entry.approvalState.pending':
      '{approval}: czeka na decyzję.',
    'dist.entry.approvalState.approved':
      '{approval}: zatwierdzone.',
    'dist.entry.approvalState.rejected':
      '{approval}: odrzucone.',
    'dist.postedMovedNote':
      'Poniższe liczby to księgi w obecnym stanie, a nie zaksięgowany zapis {entry}.',
    'dist.postedMovedAsk':
      'Zapytaj księgowego, czy różnica wymaga zapisu korygującego.',
    'dist.approval.wayOutApprovedAgain':
      'Nie zostanie zaksięgowany. Aby go usunąć, agent próbuje go zaksięgować, Pacioli odmawia, a wtedy agent go usuwa i przygotowuje ponownie do Twojego zatwierdzenia.',
    'dist.approval.wayOutApprovedReplaced':
      'Nie zostanie zaksięgowany. Aby go usunąć, agent próbuje go zaksięgować, Pacioli odmawia, a wtedy agent go usuwa; szkic {entry} jest już zgodny z księgami i go zastępuje.',
    'dist.approval.wayOutApprovedDiscard':
      'Nie zostanie zaksięgowany. Aby go usunąć, agent próbuje go zaksięgować, Pacioli odmawia, a wtedy agent go usuwa.',
    'dist.monthEndStays':
      'Do tego czasu pozostaje tu otwarty, a okres nie jest gotowy do zamknięcia.',
    'dist.fact.posted':
      'podział za rok {year} jest już zaksięgowany ({entries})',
    'dist.approval.staleApproved':
      'Ten podział dochodu nie zgadza się już z księgami: {fact}.',
    'dist.approval.stalePostedApproved':
      'Podział za rok {year} jest już zaksięgowany ({entries}).',
    'dist.approval.staleRefusedApproved':
      'Ten szkic nie pasuje już do roku: {reason}',
    'coop.refusal.nothingSaved':
      'Niczego nie zapisano.',
    'coop.refusal.NOT_A_COOPERATIVE':
      'Ta firma nie jest spółdzielnią w dniu {date}, więc tego dnia nie ma statutu ani członków. Aby prowadzić księgi spółdzielni, zmień jej formę organizacyjną na Spółdzielnia w Ustawieniach.',
    'coop.refusal.CHARTER_PERCENT_INVALID':
      'Udział to procent od 0 do 100, z najwyżej dwoma miejscami po przecinku (na przykład 5 lub 12,5).',
    'coop.refusal.CHARTER_FUND_TWICE':
      'Fundusz {name} podano dwa razy: podaj każdy fundusz raz.',
    'coop.refusal.CHARTER_FUNDS_OVER.members':
      'Fundusze biorą {percent} dochodu od członków; razem mogą wziąć najwyżej 100%.',
    'coop.refusal.CHARTER_FUNDS_OVER.others':
      'Fundusze biorą {percent} dochodu od innych; razem mogą wziąć najwyżej 100%.',
    'coop.refusal.CHARTER_INDIVISIBLE_LOW':
      'Fundusze niepodzielne biorą co najmniej {floor} dochodu od innych dla {kind} (ustawa o spółdzielniach z 2023 r., art. 84). {percent} to mniej.',
    'coop.refusal.CHARTER_USE_SHARE_LOW':
      'Co najmniej {floor} dochodu od członków, po funduszach, wypłaca się według korzystania (ustawa o spółdzielniach z 2023 r., art. 86). {percent} to mniej.',
    'coop.refusal.CHARTER_DATE_TAKEN':
      'Statut ma już zasady obowiązujące od {date}. Podaj inną datę.',
    'coop.refusal.CHARTER_DATE_TAKENLatest':
      'Statut ma już zasady obowiązujące od {date}. Podaj inną datę albo najpierw wycofaj tę zmianę.',
    'coop.refusal.CHARTER_NOT_LATEST':
      'Wycofać można tylko najnowszą zmianę: zasady od {latest} przyszły po zasadach od {from}. Najpierw wycofaj tamte.',
    'coop.refusal.CHARTER_CHANGE_UNKNOWN':
      'Ta zmiana statutu już nie obowiązuje. Odśwież stronę, aby zobaczyć obecne zmiany.',
    'coop.refusal.MEMBER_ALREADY':
      '{party} jest już członkiem: {kind} od {date}. Aby zmienić rodzaj, użyj Zmień rodzaj.',
    'coop.refusal.MEMBER_NOT_ADMITTED.change':
      '{party} nie jest członkiem, więc nie ma czego zmieniać. Najpierw przyjmij tę osobę.',
    'coop.refusal.MEMBER_NOT_ADMITTED.leave':
      '{party} nie jest członkiem, więc nie ma odejścia do zapisania. Najpierw przyjmij tę osobę.',
    'coop.refusal.MEMBER_DATES_ORDER':
      'Najnowsza zmiana dla {party} jest z {date}; nowa musi być późniejsza. Aby poprawić najnowszą, najpierw ją wycofaj.',
    'coop.refusal.MEMBER_CHANGE_NOT_LATEST':
      'Wycofać można tylko najnowszą zmianę dla {party}: zmiana z {latest} przyszła po zmianie z {from}. Najpierw wycofaj tamtą.',
    'coop.refusal.MEMBER_CHANGE_UNKNOWN':
      'Ta zmiana członkostwa już nie obowiązuje. Odśwież stronę, aby zobaczyć obecne zmiany.',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL':
      'Zaksięgowane wiersze kapitału członków wskazują {party} {when} ({entries}). {what} sprawiłoby, że wskazują kogoś, kto w ich datach nie miał kapitału. {way}',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.on':
      'w dniu {date}',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.fromTo':
      'od {from} do {to}',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.more':
      '{entries} i jeszcze {count}',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.what.leave':
      'Zapisanie {date} jako ostatniego dnia',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.what.change':
      'Zmiana rodzaju na członka stowarzyszonego bez kapitału od {date}',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.what.withdraw':
      'Wycofanie zmiany z {date}',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.way.leave':
      'Podaj datę {last} lub późniejszą albo, jeśli te zapisy były błędne, poproś agenta, by najpierw je odwrócił.',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.way.change':
      'Podaj datę po {last} albo, jeśli te zapisy były błędne, poproś agenta, by najpierw je odwrócił.',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.way.withdraw':
      'Jeśli ta zmiana była błędna, poproś agenta, by najpierw odwrócił te zapisy; potem ją wycofaj, zapisz właściwą zmianę i poproś o ponowne przygotowanie zapisów.',
    'coop.refusal.ACCOUNT_CLOSED':
      'Konto {account} jest zamknięte. Najpierw otwórz je ponownie w planie kont.',
    'coop.refusal.CHART_UNKNOWN':
      'Konto spółdzielni zakłada się obok konta {leaf} z TT133, a ta firma nie ma konta {leaf}.',
    'assets.book.jump':
      'Majątek niepodzielny i fundusz',
    // task k113 (Product/UX PRODUCTUX-1): members page, one card.
    'coop.members.notCoop':
      'Ta firma nie jest spółdzielnią, więc nie prowadzi rejestru członków.',
    // task k113 (Product/UX PRODUCTUX-1): members page, one card.
    'coop.members.partyHelp':
      'Kontrahent tej firmy, pod nazwą z list. Nowego członka dodaje jako kontrahenta Twój agent: poproś agenta o dodanie go (pod dokładnie tą nazwą), a potem przyjmij go tutaj.',
    'coop.members.partyUnknown':
      '„{party}” nie jest jeszcze kontrahentem tej firmy. Poproś agenta o dodanie go jako kontrahenta pod dokładnie tą nazwą, a potem przyjmij go ponownie. Nic nie zostało zapisane.',
    'coop.members.rowsTotal':
      'Członkowie powyżej',
    'coop.members.leftHeld':
      'Nadal w rękach byłych członków',
    'coop.members.withdrawOf':
      'Wycofaj zmianę z {date}: {party}',
    // task u104 (issue 104 P6): assessments, delinquent units, late fees.
    'nav.assessments': 'Opłaty',
    'nav.delinquent': 'Zaległe lokale',
    'assess.title': 'Harmonogramy opłat',
    'assess.intro': 'Jak stowarzyszenie obciąża właścicieli i co zostało przygotowane. Agent przygotowuje faktury, a Ty je zatwierdzasz.',
    'assess.introViewer': 'Jak stowarzyszenie obciąża właścicieli i co zostało przygotowane.',
    'assess.howToAsk': 'Aby obciążyć należny okres, poproś agenta: „przygotuj należne opłaty”. Faktury trafią do Ciebie do zatwierdzenia jako jedna partia.',
    'assess.none': 'Nie ma jeszcze harmonogramu opłat. Poproś agenta o jego utworzenie: ile za lokal (lub łącznie, w podziale według udziałów), jak często, dzień wystawienia i termin płatności.',
    'assess.noneViewer': 'Nie ma jeszcze harmonogramu opłat.',
    'assess.special': 'Opłata specjalna',
    'assess.ended': 'Zakończony',
    'assess.dueNotDrafted': 'Należne, jeszcze nieprzygotowane: {periods}',
    'assess.dueSkipped.title': 'Lokale pominięte, jeszcze do obciążenia:',
    'assess.dueSkipped.unit': '{unit}: {why}, za {periods}',
    'assess.dueSkipped.next': 'Najpierw popraw każdy z nich (właściciela lokalu zapisuje się na stronie Lokale i właściciele), potem poproś agenta: „przygotuj należne opłaty”; obciąży te lokale.',
    'assess.next': 'Następny okres: {period}',
    'assess.term.amount': 'Kwota',
    'assess.term.billed': 'Wystawiana',
    'assess.term.due': 'Termin',
    'assess.term.runs': 'Okres obowiązywania',
    'assess.term.item': 'Pozycja',
    'assess.basis.equal.monthly': '{amount} za lokal, co miesiąc',
    'assess.basis.share.monthly': '{amount} co miesiąc, w podziale według udziałów lokali',
    'assess.basis.equal.quarterly': '{amount} za lokal, co kwartał',
    'assess.basis.share.quarterly': '{amount} co kwartał, w podziale według udziałów lokali',
    'assess.basis.equal.yearly': '{amount} za lokal, co rok',
    'assess.basis.share.yearly': '{amount} co rok, w podziale według udziałów lokali',
    'assess.billed.day': '{day}. dnia miesiąca',
    'assess.billed.last': 'Ostatniego dnia miesiąca',
    'assess.dueSameDay': 'W dniu wystawienia',
    'assess.dueDays.one': '{count} dzień po wystawieniu',
    'assess.dueDays.other': '{count} dnia po wystawieniu',
    'assess.dueDays.few': '{count} dni po wystawieniu',
    'assess.dueDays.many': '{count} dni po wystawieniu',
    'assess.runs.from': 'Od {from}',
    'assess.runs.fromUntil': 'Od {from} do {until}',
    'assess.drafted.title': 'Przygotowane okresy',
    'assess.drafted.none': 'Nic jeszcze nie przygotowano.',
    'assess.part.posted': 'zaksięgowane: {n}',
    'assess.part.waiting': 'czeka na zatwierdzenie: {n}',
    'assess.part.discarded': 'odrzucone: {n}',
    'assess.part.cancelled': 'anulowane: {n}',
    'assess.part.skipped': 'pominięte: {n}',
    'assess.skip.unit': '{unit}: {why}',
    'assess.skip.whole': 'Nic nie przygotowano: {why}.',
    'assess.skip.code.UNIT_NO_OWNER': 'brak właściciela',
    'assess.skip.code.NO_ACTIVE_UNITS': 'brak aktywnych lokali',
    'assess.skip.code.SHARE_MISSING': 'lokal bez udziału',
    'assess.skip.code.SHARES_DONT_ADD_UP': 'udziały nie sumują się do 100%',
    'assess.skip.code.PERIOD_LOCKED': 'okres jest zamknięty',
    'assess.skip.next': 'Po poprawieniu poproś agenta o ponowne przygotowanie okresu {period}.',
    'assess.showAll': 'Pokaż wszystkie okresy ({count})',
    'assess.showLatest': 'Pokaż 12 ostatnich',
    'delinq.title': 'Zaległe lokale',
    'delinq.intro': 'Lokale z opłatą po terminie, według ksiąg, najstarsze zaległości najpierw. Każdy lokal otwiera swoją kartotekę.',
    'delinq.summary.one': '{count} lokal ma {overdue} zaległości na dzień {date} (łącznie do zapłaty {total}).',
    'delinq.summary.other': '{count} lokalu ma {overdue} zaległości na dzień {date} (łącznie do zapłaty {total}).',
    'delinq.summary.few': '{count} lokale mają {overdue} zaległości na dzień {date} (łącznie do zapłaty {total}).',
    'delinq.summary.many': '{count} lokali ma {overdue} zaległości na dzień {date} (łącznie do zapłaty {total}).',
    'delinq.none': 'Żaden lokal nie ma zaległości na dzień {date}.',
    'delinq.col.unit': 'Lokal',
    'delinq.col.owners': 'Właściciele',
    'delinq.col.overdue': 'Zaległe razem',
    'delinq.col.lastPaid': 'Ostatnia wpłata',
    'delinq.col.lateFees': 'Opłaty za zwłokę',
    'delinq.noPayment': 'Brak wpłat',
    'delinq.totals': 'Wszystkie wymienione lokale',
    'delinq.ruleAgent': 'Agent przygotowuje opłaty za zwłokę według tej zasady; trafiają do Ciebie do zatwierdzenia.',
    'delinq.noRule': 'Brak zasady opłat za zwłokę: opłaty nie są przygotowywane.',
    'delinq.setRule': 'Ustaw ją w Ustawieniach, Stowarzyszenie',
    'delinq.changeRule': 'Zmień ją w Ustawieniach, Stowarzyszenie',
    'lateFee.title': 'Opłaty za zwłokę',
    'lateFee.rule.both': 'Opłata za zwłokę: {amount} lub {percent}% zaległej opłaty, jeśli więcej, naliczana raz za każdą opłatę {grace}{min}.',
    'lateFee.rule.amount': 'Opłata za zwłokę: {amount}, naliczana raz za każdą opłatę {grace}{min}.',
    'lateFee.rule.percent': 'Opłata za zwłokę: {percent}% zaległej opłaty, naliczana raz za każdą opłatę {grace}{min}.',
    'lateFee.grace.one': 'niezapłaconą {count} dzień po terminie',
    'lateFee.grace.other': 'niezapłaconą {count} dnia po terminie',
    'lateFee.grace.few': 'niezapłaconą {count} dni po terminie',
    'lateFee.grace.many': 'niezapłaconą {count} dni po terminie',
    'lateFee.graceNone': 'niezapłaconą po terminie',
    'lateFee.min': ', gdy zaległość wynosi co najmniej {minimum}',
    'lateFee.none': 'Brak zasady: opłaty za zwłokę nie są przygotowywane.',
    'lateFee.note': 'To własna zasada stowarzyszenia. Statut i prawo stanowe mogą ograniczać opłaty za zwłokę; sprawdź je przed ustawieniem.',
    'lateFee.field.grace': 'Dni karencji po terminie',
    'lateFee.field.amount': 'Stała opłata',
    'lateFee.field.percent': 'Procent zaległości',
    'lateFee.field.minimum': 'Tylko gdy zaległość wynosi co najmniej',
    'lateFee.field.item': 'Pozycja, na którą naliczana jest opłata',
    'lateFee.help.optional': 'Pozostaw puste, jeśli brak.',
    'lateFee.help.percent': 'Przy stałej opłacie naliczana jest wyższa kwota. Pozostaw puste, jeśli brak.',
    'lateFee.help.item': 'Pozycje księgowane na 4200 Opłaty za zwłokę i kary.',
    'lateFee.noItem': 'Żadna pozycja nie jest jeszcze księgowana na 4200 Opłaty za zwłokę i kary. Poproś agenta o jej dodanie (np. „Opłata za zwłokę”), a potem ustaw zasadę tutaj.',
    'lateFee.err.fee': 'Podaj stałą opłatę, procent lub oba.',
    'lateFee.err.amount': 'Kwota, np. 25.00.',
    'lateFee.err.percent': 'Procent od 0.0001 do 100, np. 10 lub 1.5.',
    'lateFee.err.grace': 'Pełna liczba dni, od 0 do 365.',
    'lateFee.err.item': 'Wybierz pozycję.',
    'lateFee.save': 'Zapisz zasadę opłat za zwłokę',
    'lateFee.clear': 'Usuń zasadę',
    'lateFee.done': 'Zapisano. {rule}',
    'lateFee.cleared': 'Zasada usunięta: opłaty za zwłokę nie są przygotowywane.',
    'unitLedger.withdrawnBilled.one': '{invoices} nadal obciąża: {name} (własność wycofana). Poproś agenta o fakturę korygującą.',
    'unitLedger.withdrawnBilled.other': '{invoices} nadal obciążają: {name} (własność wycofana). Poproś agenta o faktury korygujące.',
    'unitLedger.withdrawnBilled.few': '{invoices} nadal obciążają: {name} (własność wycofana). Poproś agenta o faktury korygujące.',
    'unitLedger.withdrawnBilled.many': '{invoices} nadal obciążają: {name} (własność wycofana). Poproś agenta o faktury korygujące.',
    'unitLedger.withdrawnBilledFact.one': '{invoices} nadal obciąża: {name} (własność wycofana).',
    'unitLedger.withdrawnBilledFact.other': '{invoices} nadal obciążają: {name} (własność wycofana).',
    'unitLedger.withdrawnBilledFact.few': '{invoices} nadal obciążają: {name} (własność wycofana).',
    'unitLedger.withdrawnBilledFact.many': '{invoices} nadal obciążają: {name} (własność wycofana).',
    "pitReturn.foreignInput": "Kwoty płac pozostają w VND. Dla każdej listy z potrąconym podatkiem podaj jej zapis księgowy, aby porównać księgi według kursu tego zapisu.",
    "pitReturn.runCol.journalEntry": "Zapis księgowy płac",
    "pitReturn.runColWhat.journalEntry": "Zapis tej listy płac; wymagany przy potrąconym podatku w księgach walutowych.",
    "pitReturn.problem.journalEntry": "Podaj prawidłową nazwę zapisu płac.",
    "pitReturn.refused.entryRequired": "Podaj zapis księgowy każdej listy z potrąconym podatkiem. Każdy zapis ma własny kurs VND.",
    "pitReturn.refused.entryInvalid": "Sprawdź {document}: podaj ważny zapis płac za {period}, który ujmuje potrącony podatek.",
    "pitReturn.ledgerCurrency": "To porównanie jest w {currency}. Formularz powyżej pozostaje w VND.",
    "pitReturn.foreignLedgerTotals": "Księgi ujmują potrącenia {ledger}; listy płac przeliczone po kursach zapisów dają {declared}.",
    "pitReturn.entryRate": "— {rate} VND za jeden {currency}; źródło: {source}.",
    "pitReturn.lineRate": "Kurs w wierszu zapisu",
    "pitReturn.rateChanged": "Poprzednio {rate}; źródło: {source}.",
    "pitReturn.issue.PIT_RATE_CHANGED": "Zapisany kurs VND się zmienił. Powyższe zapisy wskazują poprzednie i aktualne kursy; zaksięgowane kwoty pozostają bez zmian.",
    "pitReturn.problem.entryRequired": "{code} ({month}): podaj zapis księgowy tej listy płac.",
    "pitReturn.issue.PIT_PAYROLL_DRAFT": "Te zapisy są szkicami: księga uwzględni je po zatwierdzeniu i zaksięgowaniu.",
    "vatReturn.issue.fctDeduction": "VAT wykonawców w [24] wynosi {declared} VND; dokumenty źródłowe obciążają 1331 kwotą {booked} VND. Poproś księgowego o sprawdzenie odliczenia.",
    "vatReturn.issue.fctUndecided": "Dane wykonawców {parties} są niepełne; ich VAT jest pominięty, dopóki nie ustalisz warunków na stronie Wykonawcy zagraniczni.",
    "citVnd.units": "Formularz i wybory: VND. Kontrola księgi: {currency}.",
    "citVnd.counts": "{entered} dokumentów wprowadzonych w VND; {converted} przeliczonych według własnego kursu.",
    "citVnd.sources": "Źródła kursów VND",
    "citVnd.now": "Bieżący kurs",
    "citVnd.before": "Pierwszy zapisany kurs",
    "citVnd.rateDetails": "Pokaż lub ukryj szczegóły kursów",
    "citVnd.lineRate": "Kurs z wiersza zapisu w VND",
    "citVnd.showAll": "Pokaż wszystkie: {count}",
    "citVnd.exchangeTitle": "Pominięte różnice kursowe",
    "citVnd.exchangeHelp": "Automatyczne różnice kursowe pominięto w wyniku i podatku w VND do potwierdzenia ich ujęcia przez księgowego.",
    "citVnd.exchangeTotals.one": "{count} wiersz: zyski {gains} {currency}; straty {losses} {currency}.",
    "citVnd.exchangeTotals.few": "{count} wiersze: zyski {gains} {currency}; straty {losses} {currency}.",
    "citVnd.exchangeTotals.many": "{count} wierszy: zyski {gains} {currency}; straty {losses} {currency}.",
    "citVnd.exchangeTotals.other": "{count} wiersza: zyski {gains} {currency}; straty {losses} {currency}.",
    "citVnd.exchange.gain": "zysk",
    "citVnd.exchange.loss": "strata",
    "citVnd.capOmission": "Limit również pomija te różnice kursowe.",
    "citVnd.ledgerTitle": "Kontrola księgi · {account} · {currency}",
    "citVnd.ledger.opening": "Saldo początkowe",
    "citVnd.ledger.setAside": "Naliczony CIT",
    "citVnd.ledger.fctWithheld": "Potrącony CIT wykonawców",
    "citVnd.ledger.paidInYear": "Własny CIT zapłacony w roku",
    "citVnd.ledger.fctPaidInYear": "CIT wykonawców zapłacony w roku",
    "citVnd.ledger.closing": "Saldo końcowe",
    "citVnd.ledger.entries": "Zapisy CIT",
    "citVnd.ledger.payments": "Płatności",
    "citVnd.ledger.differences": "Inne zmiany do sprawdzenia",
    "citVnd.q1Help": "Wpisz VND, nie kwotę księgi w {currency}. Naliczone w Q1: {amount} VND.",
    "citVnd.amountHelp": "Wpisz pełne VND. Szacunek i podatek ostateczny pozostają w VND.",
    "citVnd.priorIncomplete": "Przychody poprzedniego roku pomijają automatyczne różnice kursowe. Poproś księgowego o potwierdzenie zwolnienia; tutaj go nie zastosowano.",
    // issue 139 (task hh5): an individual landlord's page and type.
    "nav.landlord": "Najem i podatki",
    "nav.about.landlord": "Umowy najmu, roczny czynsz i podatek od niego.",
    "landlord.title": "Najem i podatki",
    "landlord.preview": "Podgląd: Pacioli liczy podatek od czynszu z umów zapisanych przez agenta i niczego nie składa. Sprawdź z księgowym przed złożeniem i zapłatą.",
    "landlord.periodLabel": "Zeznanie",
    "landlord.periodOption": "{period} · termin {date}",
    "landlord.period.H1": "Pierwsze półrocze {year}",
    "landlord.period.H2": "Drugie półrocze {year}",
    "landlord.period.year": "Rok {year}",
    "landlord.notLandlord": "Ta strona jest dla osoby fizycznej wynajmującej nieruchomości. Ta firma to {type}, więc nie ma tu rejestru umów.",
    "landlord.notLandlordOwner": "Jeśli wynajmujesz nieruchomości jako osoba fizyczna, zmień typ organizacji na osobę wynajmującą w Ustawieniach, w sekcji Firma.",
    "landlord.toSettings": "Otwórz Ustawienia",
    "landlord.empty": "Brak umów najmu",
    "landlord.emptyHelp": "Poproś agenta o zapisanie nieruchomości i umów. Roczny czynsz i podatek pojawią się tu po dodaniu pierwszej umowy.",
    "landlord.saved": "Zapisano: wyliczenia uwzględniają twój wybór.",
    "landlord.withheld": "Pojawi się ponownie po odczytaniu danych: zależy od właśnie zapisanego wyboru.",
    "landlord.unchanged": "Nic się nie zmieniło: to już twój wybór.",
    "landlord.taxTitle": "{period}: 01/BĐS (podgląd)",
    "landlord.yearRent": "Czynsz za {year} ze wszystkich umów: {amount}",
    "landlord.status.over": "Ponad 1 mld: opodatkowany",
    "landlord.status.under": "Do 1 mld: bez podatku",
    "landlord.threshold": "Roczny czynsz wobec progu 1 mld đồng",
    "landlord.limit": "{percent}% z {amount} rocznie, do której czynsz nie jest opodatkowany (dekret 68/2026, próg 1 mld według dekretu 141/2026).",
    "landlord.vat": "VAT",
    "landlord.pit": "PIT",
    "landlord.payBy": "złóż i zapłać do {date}",
    "landlord.ownerChooses": "Wybiera je tylko właściciel, na tej stronie.",
    "landlord.choose": "Wybierz rozliczenie i odliczenie",
    "landlord.change": "Zmień rozliczenie i odliczenie",
    "landlord.linesCaption": "Część A formularza 01/BĐS, pole po polu",
    "landlord.line.10": "Czynsz z umów, które rozliczasz",
    "landlord.line.11": "Odliczenie (z 1 mld)",
    "landlord.line.12": "VAT należny: 5% z [10]",
    "landlord.line.13": "PIT od czynszu: 5% z [10] minus [11]",
    "landlord.line.14": "Kary i odszkodowania otrzymane",
    "landlord.line.15": "PIT od nich: 5% z [14]",
    "landlord.line.16": "PIT należny: [13] + [15]",
    "landlord.line.17": "PIT zwolniony",
    "landlord.line.18": "PIT do zapłaty: [16] − [17]",
    "landlord.line.19": "Razem do zapłaty: [12] + [18]",
    "landlord.paymentsTitle": "Część B: gdzie zapłacić, według lokalizacji nieruchomości",
    "landlord.col.place": "Lokalizacja",
    "landlord.col.due": "Termin",
    "landlord.formTitle": "Twoje wybory na {year}",
    "landlord.filing": "Jak często rozliczasz",
    "landlord.filingTwice": "Dwa razy w roku: do {first} za pierwsze półrocze, do {second} za drugie",
    "landlord.filingOnce": "Raz w roku: do {date}",
    "landlord.filingNeeded": "Wybierz raz lub dwa razy w roku.",
    "landlord.allowance": "Które umowy biorą odliczenie 1 mld",
    "landlord.allowanceHelp": "Cały czynsz ma stawkę 5%, więc zmienia to miejsce zapłaty, nie kwotę podatku. Zostaw wszystko puste, by użyć podziału Pacioli.",
    "landlord.allowanceTenant": "{address}, rozlicza {tenant}: {amount}, według umowy",
    "landlord.allowanceRent": "Czynsz w tym roku: {amount}",
    "landlord.placed": "Przydzielono {placed} z {limit}, łącznie z kwotami z umów",
    "landlord.suggest": "Propozycja Pacioli",
    "landlord.overLimit": "Kwoty przekraczają {limit}. Zmniejsz którąś przed zapisaniem.",
    "landlord.amountBad": "Kwoty w pełnych đồng, np. 300 000 000.",
    "landlord.save": "Zapisz wybory",
    "landlord.cancel": "Anuluj",
    "landlord.bkTitle": "{period}: 01/BK-BĐS, umowa po umowie",
    "landlord.bkNone": "W tym okresie żadna twoja umowa nie trafia do załącznika: za wszystkie rozliczają najemcy.",
    "landlord.bk.lease": "Umowa [03]–[08]",
    "landlord.bk.09": "Czynsz",
    "landlord.bk.10": "Odliczenie",
    "landlord.bk.11": "Kary, odszkodowania",
    "landlord.bk.12": "VAT",
    "landlord.bk.13": "PIT",
    "landlord.bk.contractValue": "wartość umowy {amount}",
    "landlord.bk.total": "Razem",
    "landlord.bk.20": "PIT zwolniony",
    "landlord.bk.21": "VAT do zapłaty",
    "landlord.bk.22": "PIT do zapłaty",
    "landlord.tenantTitle": "{period}: umowy rozliczane przez najemcę",
    "landlord.tenant.lease": "Umowa",
    "landlord.tenant.rent": "Czynsz w okresie",
    "landlord.tenant.allowance": "Odliczenie z umowy",
    "landlord.tenant.vat": "VAT płacony przez najemcę (rok)",
    "landlord.tenant.pit": "PIT płacony przez najemcę (rok)",
    "landlord.reg.title": "Umowy i nieruchomości",
    "landlord.reg.agent": "Agent dodaje i zmienia umowy oraz nieruchomości; powyższe wyliczenia pochodzą z nich.",
    "landlord.reg.leases": "Umowy najmu",
    "landlord.reg.lease": "Nieruchomość i najemca",
    "landlord.reg.term": "Okres",
    "landlord.reg.rent": "Czynsz",
    "landlord.reg.files": "Kto rozlicza",
    "landlord.reg.deposit": "Kaucja",
    "landlord.reg.rentMonthly": "{amount} miesięcznie",
    "landlord.reg.rentEvery": "{amount} co {months} mies.",
    "landlord.reg.rentAhead": "{amount} z góry za {months} mies.",
    "landlord.reg.tenantFiles": "Najemca",
    "landlord.reg.youFile": "Ty",
    "landlord.reg.kind.organization": "organizacja",
    "landlord.reg.kind.individual": "osoba fizyczna",
    "landlord.reg.properties": "Nieruchomości",
    "landlord.reg.property": "Nieruchomość",
    "landlord.reg.typeCol": "Rodzaj",
    "landlord.reg.share": "Twój udział",
    "landlord.reg.prop.house": "Dom",
    "landlord.reg.prop.apartment": "Mieszkanie",
    "landlord.reg.prop.shortTerm": "Krótki najem",
    "landlord.reg.prop.commercial": "Lokal, biuro lub magazyn",
    "landlord.reg.prop.land": "Grunt",
    "landlord.reg.prop.otherKind": "Inne",
    "orgType.landlord": "Osoba fizyczna wynajmująca nieruchomości",
    "orgType.brings.landlord": "Rejestr umów zamiast ksiąg przedsiębiorstwa: nieruchomości i umowy, roczny czynsz wobec 1 mld đồng oraz VAT i PIT od niego jako 01/BĐS z 01/BK-BĐS, na stronie Najem i podatki. Podgląd: Pacioli niczego nie składa.",
    "forms.otherType.landlord": "{form} to formularz według okólnika 133/2016, dla przedsiębiorstwa. Osoba wynajmująca nim nie jest: jej czynsz i podatek są na własnej stronie.",
    "forms.hiddenChart.landlord": "Osoba wynajmująca nie jest przedsiębiorstwem, więc żaden formularz tutaj nie jest jej. Czynsz, 01/BĐS i 01/BK-BĐS są na stronie Najem i podatki.",
    "forms.landlordLink": "Otwórz stronę Najem i podatki",
    "cit.hiddenChart.landlord": "Osoba wynajmująca nie rozlicza podatku dochodowego od przedsiębiorstw: nie jest przedsiębiorstwem. PIT od czynszu jest na stronie Najem i podatki.",
    "vatReturn.notTheirs.landlord": "Osoba wynajmująca nie składa 01/GTGT: VAT od czynszu deklaruje się na 01/BĐS, na stronie Najem i podatki. Ta strona odczytuje 01/GTGT, deklarację metody odliczeń.",
    "books.intro.landlord": "Osoba wynajmująca prowadzi rejestr umów, nie księgi przedsiębiorstwa: księgi okólnika 133 nie są wymienione. Czynsz i podatek są na stronie Najem i podatki. Podgląd: Pacioli niczego nie składa.",
    "books.notOwn.landlord": "{book} to księga według okólnika 133/2016, dla przedsiębiorstwa. Osoba wynajmująca nim nie jest: jej umowy są na stronie Najem i podatki.",
    // issue 128 (task fc1): the owner's foreign contractor choices.
    // issue 111 (task vn11): the Related parties page.
    'nav.vndRates': 'Kursy VND',
    'nav.about.vndRates':
      'Kurs đonga dla każdego dokumentu, do deklaracji w VND, gdy księgi są w innej walucie.',
    'rates.title': 'Kursy VND',
    'rates.intro':
      'Księgi są w {currency}, a wietnamskie deklaracje w VND. Każdy dokument w innej walucie potrzebuje kursu w đongach.',
    'rates.preview':
      'Podgląd: wietnamski księgowy musi potwierdzić kursy przed złożeniem deklaracji. Zaksięgowane zapisy się nie zmieniają.',
    'rates.notHere':
      'Ta strona jest dla firmy w Wietnamie, która prowadzi księgi w innej walucie.',
    'rates.tab.missing': 'Brakujące ({count})',
    'rates.tab.recorded': 'Zapisane ({count})',
    'rates.none': 'Każdy dokument od {from} do {to} ma kurs.',
    'rates.lost.one': '{page}: ta strona nie znalazła {count} potrzebnego dokumentu: {documents}. Mógł zostać w międzyczasie anulowany. Otwórz deklarację ponownie. Jeśli nadal go wymienia, poproś agenta o zapisanie kursu.',
    'rates.lost.few': '{page}: ta strona nie znalazła potrzebnych dokumentów (liczba: {count}): {documents}. Mogły zostać w międzyczasie anulowane. Otwórz deklarację ponownie. Jeśli nadal je wymienia, poproś agenta o zapisanie kursów.',
    'rates.lost.many': '{page}: ta strona nie znalazła potrzebnych dokumentów (liczba: {count}): {documents}. Mogły zostać w międzyczasie anulowane. Otwórz deklarację ponownie. Jeśli nadal je wymienia, poproś agenta o zapisanie kursów.',
    'rates.lost.other': '{page}: ta strona nie znalazła potrzebnych dokumentów (liczba: {count}): {documents}. Mogły zostać w międzyczasie anulowane. Otwórz deklarację ponownie. Jeśli nadal je wymienia, poproś agenta o zapisanie kursów.',
    'rates.noneNamed': 'Każdy dokument potrzebny do deklaracji ma kurs.',
    'rates.noneRecorded': 'Nie zapisano jeszcze kursów dla dokumentów od {from} do {to}.',
    'rates.ownerOnly': 'Kursy zapisuje właściciel lub jego agent.',
    'rates.chooseFirst':
      'Wybierz powyżej, którego kursu użyć, a potem wpisz kurs na każdy dzień.',
    'rates.method': 'Który kurs',
    'rates.which.single':
      'Jeden kurs dla obu: średnia kursów kupna i sprzedaży banku dla przelewów',
    'rates.which.split':
      'Kurs kupna dla wpływów, kurs sprzedaży dla wypływów. Każdy powinien mieścić się w 1% od średniej',
    'rates.which.law':
      'Okólnik 133 (art. 52) i okólnik 99 (konto 413) dopuszczają jeden kurs: średni lub w granicach 1% od niego. Dotyczą prowadzenia ksiąg; nie znaleźliśmy przepisu o deklaracjach, gdy księgi są w innej walucie. Zapytaj księgowego.',
    'rates.line.single': 'Jeden kurs średni',
    'rates.line.split': 'Kupno dla wpływów, sprzedaż dla wypływów',
    'rates.source.both': 'Skąd pochodzi kurs',
    'rates.source.in': 'Skąd pochodzi kurs dla wpływów',
    'rates.source.out': 'Skąd pochodzi kurs dla wypływów',
    'rates.source.help':
      'Bez daty, na przykład „Vietcombank, kurs kupna dla przelewów”. Data każdego dnia zostanie dodana.',
    'rates.dateWords': 'Tekst zamiast daty (opcjonalnie)',
    'rates.dateWords.help':
      'Dla średniej tygodniowej lub miesięcznej, na przykład „średnia za sierpień 2026”. Zastępuje datę przy każdym dniu.',
    'rates.setup.done': 'Gotowe',
    'rates.setup.change': 'Zmień',
    'rates.side.in': 'Wpływy',
    'rates.side.out': 'Wypływy',
    'rates.field.both': 'Đongi za jeden {currency}, {date}',
    'rates.field.in': 'Đongi za jeden {currency}, wpływy, {date}',
    'rates.field.out': 'Đongi za jeden {currency}, wypływy, {date}',
    'rates.column': 'Wpisz liczbę đongów za jedną jednostkę waluty.',
    'rates.result': '{rate} đonga. {amount} = {dong} đongów',
    'rates.perUnit': '{rate} đonga za jeden {currency}',
    'rates.ask': 'Czy {document} to wpływ, czy wypływ? Dokument tego nie mówi.',
    'rates.advance':
      '{amount} z tej kwoty zapłacono wcześniej, {date} ({payment}). Ta część powinna zachować kurs z tamtego dnia, ale Pacioli stosuje jeden kurs do całego dokumentu: zapytaj księgowego.',
    'rates.source.another': 'Inne źródło dla tego dnia',
    'rates.source.day': 'Źródło z datą',
    'rates.source.sameAgain': 'Użyj źródła nad listą',
    'rates.doubt.far':
      'Ten kurs różni się o ponad 5% od kursu z {date}: {rate} đonga za jeden {currency}.',
    'rates.doubt.swapped':
      'Ten kurs jest wyższy niż kurs dla wypływów z tego dnia, {rate}. Bank kupuje taniej, niż sprzedaje: czy kursy nie są zamienione?',
    'rates.sure': 'Kurs jest poprawny',
    'rates.showAll': 'Pokaż wszystkie ({count})',
    'rates.more': 'Pokaż kolejne dni: {count}',
    'rates.moreRows': 'Pokaż kolejne: {count}',
    'rates.daysShown': 'Pokazano dni: {shown} z {total}',
    'rates.contractorTax':
      'Podatek od wykonawców zagranicznych może wymagać innego kursu. Urząd podatkowy odpowiedział, że stosuje się kurs celny; nie znaleźliśmy przepisu, który to mówi. Zapytaj księgowego.',
    'rates.save': 'Zapisz kursy',
    'rates.limit':
      'Jeden zapis obejmuje najwyżej {max} dokumentów; te kursy dotyczą {count}. Usuń kursy z kilku dni i zapisz je później.',
    'rates.noneLeft': 'Wszystkie dokumenty mają już kurs.',
    'rates.openReturn': 'Otwórz: {page}',
    'rates.changeFor': 'Zmień kurs z {date}, {rate}',
    'rates.new': 'Đongi za jeden {currency}',
    'rates.why': 'Dlaczego (opcjonalnie)',
    'rates.why.help': 'Wcześniejszy kurs zostaje w historii każdego dokumentu.',
    'rates.leave.title': 'Opuścić stronę bez zapisania?',
    'rates.leave.yes': 'Opuść',
    'rates.leave.stay': 'Zostań',
    'rates.r.empty': 'Wpisz kurs.',
    'rates.r.format': 'Nie można odczytać tej liczby. Zapisz ją tak: {example}.',
    'rates.r.zero': 'Kurs musi być większy od zera.',
    'rates.r.decimals': 'Najwyżej 9 cyfr po przecinku.',
    'rates.r.long':
      'Ta liczba jest za długa jak na kurs. Wpisz đongi za jeden {currency}, na przykład {example}.',
    'rates.r.twoWays':
      'Tę liczbę można odczytać na dwa sposoby. Dla {grouped} wpisz {plain}. Dla {decimal} wpisz {decimal}.',
    'rates.r.source': 'Podaj, skąd pochodzi kurs.',
    'rates.r.sourceLong': 'Źródło może mieć najwyżej {max} znaków.',
    'rates.r.none': 'Nie wpisano jeszcze żadnego kursu.',
    'rates.r.meanwhile':
      '{document} ma kurs zapisany po otwarciu tej strony: {rate} ({source}), zapisał: {who}. Niczego nie zapisano, a pozostałe wpisane kursy nadal tu są. {document} jest teraz w zakładce Zapisane; zapisz ponownie dla pozostałych.',
    'rates.r.meanwhileAgain':
      '{document} ma inny kurs zapisany po otwarciu tej strony: {rate} ({source}), zapisał: {who}. Niczego nie zapisano. Zapisz ponownie, aby go zastąpić.',
    'vatReturn.missingRates.open': 'Zapisz kursy VND',
    'vatReturn.missingRates.others': 'Kursy zapisuje właściciel.',
    'rates.forReturn.one':
      'Dla: {page}, {period}: {count} dokument bez kursu',
    'rates.forReturn.few':
      'Dla: {page}, {period}: {count} dokumenty bez kursu',
    'rates.forReturn.many':
      'Dla: {page}, {period}: {count} dokumentów bez kursu',
    'rates.forReturn.other':
      'Dla: {page}, {period}: {count} dokumentu bez kursu',
    'rates.forPeriod.one':
      '{page}, {period}. Od {from} do {to} {count} dokument nie ma kursu',
    'rates.forPeriod.few':
      '{page}, {period}. Od {from} do {to} {count} dokumenty nie mają kursu',
    'rates.forPeriod.many':
      '{page}, {period}. Od {from} do {to} {count} dokumentów nie ma kursu',
    'rates.forPeriod.other':
      '{page}, {period}. Od {from} do {to} {count} dokumentu nie ma kursu',
    'rates.willHave.one':
      'Kurs będzie mieć {ready} z {count} dokumentu',
    'rates.willHave.few':
      'Kurs będzie mieć {ready} z {count} dokumentów',
    'rates.willHave.many':
      'Kurs będzie mieć {ready} z {count} dokumentów',
    'rates.willHave.other':
      'Kurs będzie mieć {ready} z {count} dokumentu',
    'rates.saved.one':
      'Zapisano kurs dla {count} dokumentu. Wpis {id}.',
    'rates.saved.few':
      'Zapisano kurs dla {count} dokumentów. Wpis {id}.',
    'rates.saved.many':
      'Zapisano kurs dla {count} dokumentów. Wpis {id}.',
    'rates.saved.other':
      'Zapisano kurs dla {count} dokumentu. Wpis {id}.',
    'rates.left.one':
      'Pozostał {count} dokument.',
    'rates.left.few':
      'Pozostały {count} dokumenty.',
    'rates.left.many':
      'Pozostało {count} dokumentów.',
    'rates.left.other':
      'Pozostało {count} dokumentu.',
    'rates.changes.one':
      'Zmieni to kurs {count} dokumentu',
    'rates.changes.few':
      'Zmieni to kurs {count} dokumentów',
    'rates.changes.many':
      'Zmieni to kurs {count} dokumentów',
    'rates.changes.other':
      'Zmieni to kurs {count} dokumentu',
    'rates.leave.what.one':
      'Wpisano {count} kurs, który nie jest zapisany. Po opuszczeniu strony przepadnie.',
    'rates.leave.what.few':
      'Wpisano {count} kursy, które nie są zapisane. Po opuszczeniu strony przepadną.',
    'rates.leave.what.many':
      'Wpisano {count} kursów, które nie są zapisane. Po opuszczeniu strony przepadną.',
    'rates.leave.what.other':
      'Wpisano {count} kursu, który nie jest zapisany. Po opuszczeniu strony przepadnie.',
    'rates.quarter': '{n}. kwartał {year}',
    'rates.month': '{n}.{year}',
    'nav.relatedParties': 'Podmioty powiązane',
    'nav.about.relatedParties': 'Podmioty powiązane ze spółką, na potrzeby limitu odsetek w zeznaniu CIT.',
    'relYear.title': 'Transakcje z podmiotami powiązanymi',
    'relYear.open': 'Transakcje z nimi w {year}',
    'relYear.yearSoFar': '{year}, do dziś',
    'relYear.heading': 'Rok {year}',
    'relYear.headingSoFar': 'Rok {year}, do {date}',
    'relYear.what': 'W VND, bez VAT, w kwotach z ksiąg. Do Załącznika I, składanego z zeznaniem CIT.',
    'relYear.none': 'W {year} nie oznaczono żadnego podmiotu powiązanego.',
    'relYear.toList': 'Przejdź do podmiotów powiązanych',
    'relYear.left': 'Do ręcznego wpisania w formularzu: {sums}.',
    'relYear.leftLink': 'Zobacz dokumenty',
    'relYear.sold': 'sprzedaż {amount}',
    'relYear.bought': 'zakup {amount}',
    'relYear.s1': '1. Kim są (część I)',
    'relYear.country': 'Kraj: {country}',
    'relYear.noCountry': 'Brak kraju',
    'relYear.taxId': 'NIP: {taxId}',
    'relYear.noTaxId': 'Brak numeru podatkowego',
    'relYear.noTransactions': 'Brak transakcji w roku',
    'relYear.fixCountry': 'Kraj pochodzi z adresu podmiotu. Poproś agenta o dodanie adresu.',
    'relYear.fixTaxId': 'Brakujący numer podatkowy wpisz w formularzu samodzielnie. Jeśli zagraniczny podmiot go nie ma, formularz wymaga podania powodu.',
    'relYear.s3': '2. Sprzedaż i zakupy (część III)',
    'relYear.col.row': 'Wiersz',
    'relYear.col.sold': 'Sprzedaż (3)',
    'relYear.col.bought': 'Zakup (7)',
    'relYear.row.II': 'Wszystkie transakcje z powiązanymi',
    'relYear.row.1': 'Towary',
    'relYear.row.1.1': 'Towary, które stały się środkami trwałymi',
    'relYear.row.1.2': 'Pozostałe towary',
    'relYear.row.2': 'Usługi',
    'relYear.row.2.4.2': 'Odsetki',
    'relYear.kinds': 'Do podziału na wiersze {rows}: {sums}',
    'relYear.otherColumns': 'Suma obejmuje też to, co nie ma jeszcze wiersza. Pozostałe kolumny formularza, jak ceny porównawcze i metoda, wypełnia księgowy.',
    'relYear.rowOne': 'Wiersza I formularza (wszystkie transakcje spółki) nie ma na tej stronie: jego kolumna 3 to przychody z części 4 poniżej, a kolumna 7 to wszystkie koszty roku.',
    'relYear.likely': 'Te pozycje są w wierszu 1.2, bo zapisano je jako produkty, ale żadna nie miała w tym roku ruchu w magazynie. Jeśli któraś jest usługą, wpisz ją w formularzu w wierszu 2.',
    'relYear.s3left': '3. Do ręcznego wpisania',
    'relYear.sort': 'Usługi do podziału na rodzaje',
    'relYear.sortHow': 'Księgi nie mówią, jakiego rodzaju jest każda usługa. Księgowy przypisuje je do wierszy {rows}.',
    'relYear.unplaced': 'Bez wiersza',
    'relYear.why.otherIncome': 'Zaksięgowane jako pozostałe przychody. Jeśli to sprzedany środek trwały, wpisz w wierszu 1.1.',
    'relYear.why.discount': 'Rabat od całej faktury. Odejmij go od wierszy, w których są jej pozycje.',
    'relYear.why.invoiceRest': 'Kwota zaksięgowana na fakturze poza jej pozycjami, np. zaokrąglenie lub wykorzystane punkty.',
    'relYear.why.entry': 'To nie faktura, więc księgi nie mówią, czego dotyczy. Jeśli to nie sprzedaż ani zakup, odejmij też od sumy.',
    'relYear.why.financial': 'Na koncie finansowym, którego nie zaznaczono jako odsetki w zeznaniu CIT. Jeśli to odsetki, wpisz w wierszu 2.4.2. Jeśli to dywidenda lub różnica kursowa, odejmij od sumy.',
    'relYear.why.severalParties': 'Zapis dotyczy kilku podmiotów, więc pokazano tylko kwotę tego podmiotu, razem z ewentualnym VAT.',
    'relYear.s2': '4. Czy potrzebna jest dokumentacja cen (część II, wiersz 2a)',
    'relYear.revenue': 'Przychody w roku',
    'relYear.all': 'Wszystkie transakcje z powiązanymi, sprzedaż i zakup',
    'relYear.under': 'warunek: poniżej {limit}',
    'relYear.limits': 'Oba warunki muszą być spełnione. Prawo ma też inne warunki i przypadki, więc przed zaznaczeniem zapytaj księgowego.',
    'relYear.limitsSoFar': 'Rok się nie skończył, więc obie kwoty mogą wzrosnąć. Oba warunki muszą być spełnione. Prawo ma też inne warunki i przypadki, więc przed zaznaczeniem zapytaj księgowego.',
    'relYear.interestFrom.paid.ticked': 'Odsetki zapłacone pochodzą z kont zaznaczonych w zeznaniu CIT.',
    'relYear.interestFrom.paid.all': 'Odsetki zapłacone to całe konto 635, bo w zeznaniu CIT nie zaznaczono jeszcze żadnego konta. Różnica kursowa na koncie 635 to nie odsetki: odejmij ją od wiersza 2.4.2 i od sumy.',
    'relYear.interestFrom.earned.ticked': 'Odsetki otrzymane pochodzą z kont tam zaznaczonych.',
    'relYear.interestFrom.earned.all': 'Odsetki otrzymane to całe konto 515, bo nie zaznaczono tam dla nich żadnego konta. Dywidenda ani różnica kursowa na koncie 515 to nie odsetki: odejmij je od wiersza 2.4.2 i od sumy.',
    'relYear.checkThese': 'Sprawdź te pozycje',
    'relYear.loansWhy': 'Wiersze formularza obejmują sprzedaż i zakupy, a odsetki są w wierszu 2.4.2. Pożyczone kwoty nie mają własnego wiersza, więc są tutaj. Pożyczek na 1388 lub 3388 tu nie ma: księgi nie odróżniają ich od innych długów.',
    'relYear.capitalWhy': 'Pieniądze wniesione, wypłacone lub zainwestowane przez właściciela to nie sprzedaż ani zakup, więc formularz nie ma dla nich wiersza. Jeśli kupiono lub sprzedano udziały w spółce, zapytaj księgowego.',
    'relYear.check.one': 'Do sprawdzenia: {count} produkt, który może być usługą.',
    'relYear.check.few': 'Do sprawdzenia: {count} produkty, które mogą być usługami.',
    'relYear.check.many': 'Do sprawdzenia: {count} produktów, które mogą być usługami.',
    'relYear.check.other': 'Do sprawdzenia: {count} produktu, które mogą być usługami.',
    'relYear.s5': '5. Nieujęte powyżej',
    'relYear.loans': 'Kapitał pożyczek',
    'relYear.loan.borrowed': 'pożyczono od nich {amount}',
    'relYear.loan.repaid': 'spłacono {amount}',
    'relYear.loan.lent': 'pożyczono im {amount}',
    'relYear.loan.collected': 'odzyskano {amount}',
    'relYear.capital': 'Kapitał, udziały w zysku i inwestycje',
    'relYear.debit': 'Wn {amount}',
    'relYear.credit': 'Ma {amount}',
    'relYear.several': 'Części zapisów z kilkoma podmiotami',
    'relYear.severalHow': 'Te zapisy wymieniają podmiot powiązany i jeszcze inny, a księgi nie mówią, czyje są te kwoty. Jeśli odsetki, koszt lub przychód dotyczyły podmiotu powiązanego, dodaj je w formularzu: odsetki w wierszu 2.4.2. Pożyczki i kapitał nie mają wiersza.',
    'relYear.notInTotal': 'Suma nie obejmuje kwot z części „{heading}” poniżej. Jeśli któraś dotyczyła podmiotu powiązanego, dodaj ją przed porównaniem.',
    'relYear.accruals': 'Faktury na koszty naliczone (335)',
    'relYear.accrualsHow': 'Jeśli zapis naliczający koszt też wymieniał ten podmiot, kwota jest w sumie dwa razy: odejmij ją raz.',
    'relYear.accrualsSaid': 'Do sprawdzenia: koszt na 335 może być w sumie dwa razy.',
    'relYear.nameless': 'Odsetki w zapisach bez podmiotu',
    'relYear.namelessHow': 'Jeśli część dotyczyła podmiotu powiązanego, dodaj ją w formularzu do wiersza 2.4.2. Odsetek w zapisach, które wymieniają tylko podmioty niepowiązane, tu nie ma.',
    'relYear.interest.paid': 'zapłacone {amount}',
    'relYear.interest.earned': 'otrzymane {amount}',
    'relYear.interest.earnedWhole': 'odsetki otrzymane {amount}',
    'relYear.interest.paidWhole': 'odsetki zapłacone {amount}',
    'relYear.source': 'Formularz: Załącznik I do dekretu 255/2026/NĐ-CP. Zapłata i kompensata nie są transakcją, więc ich tu nie ma. Towary wydane lub przyjęte bez faktury liczą się po jej wystawieniu.',
    'relYear.refused.calendar': 'Rok obrotowy spółki nie zaczyna się 1 stycznia. Ta strona czyta tylko lata kalendarzowe, jak zeznanie CIT.',
    'relYear.refused.early': 'Ten formularz obowiązuje od 2026 roku.',
    'relYear.refused.micro': 'Pacioli nie czyta jeszcze transakcji z podmiotami powiązanymi dla mikroprzedsiębiorstwa, bo nie czyta też jego zeznania CIT. Zapytaj księgowego, czy składasz Załącznik I.',
    'relYear.refused.company': 'Ta strona jest dla spółki w Wietnamie, która składa zeznanie CIT.',
    'relYear.docs.one': '{count} dokument',
    'relYear.docs.few': '{count} dokumenty',
    'relYear.docs.many': '{count} dokumentów',
    'relYear.docs.other': '{count} dokumentu',
    'related.title': 'Podmioty powiązane',
    'related.intro': 'Klienci, dostawcy i inni powiązani ze spółką, na potrzeby zeznania CIT.',
    'related.preview': 'Podgląd: księgowy musi potwierdzić powiązania przed złożeniem zeznania.',
    'related.notVietnam': 'Ta strona dotyczy firm w Wietnamie; ta firma nie jest w Wietnamie.',
    'related.list': 'Oznaczone jako powiązane',
    'related.none': 'Nie oznaczono żadnego podmiotu powiązanego.',
    'related.ended': 'Zakończone {until}',
    'related.dates.both': 'Powiązanie od {since} do {until}',
    'related.dates.since': 'Powiązanie od {since}',
    'related.dates.until': 'Powiązanie do {until}',
    'related.dates.none': 'Bez dat: powiązanie przez cały czas',
    'related.mark': 'Oznacz podmiot powiązany',
    'related.ownerOnly': 'Tylko właściciel oznacza podmioty powiązane.',
    'related.f.title': 'Powiązanie: {party}',
    'related.f.party': 'Nazwa podmiotu',
    'related.f.relationship': 'Powiązania',
    'related.f.another': 'Zmień te powiązania',
    'related.f.several': 'Zaznacz wszystkie, które pasują, jak w Załączniku I.',
    'related.f.since': 'Powiązanie od (opcjonalnie)',
    'related.f.until': 'Powiązanie do (opcjonalnie)',
    'related.f.datesHelp': 'Zostaw puste, jeśli nie ma początku lub końca: gdy oba pola są puste, liczy się każdy rok.',
    'related.f.add': 'Dodaj {party} i zapisz',
    'related.f.adding': '{party} zostanie dodany przy zapisie i będzie można go wybrać jako klienta lub dostawcę.',
    'related.years.shows': 'Limit kosztów odsetek pojawi się w zeznaniu CIT za {years}.',
    'related.years.hides': 'Limit kosztów odsetek zniknie z zeznania CIT za {years}.',
    'related.years.filed': 'Jeśli któreś jest już złożone, najpierw zapytaj księgowego.',
    'related.remove.help': 'Oznaczono przez pomyłkę? Usuń oznaczenie. Jeśli powiązanie się skończyło, wypełnij pole „Powiązanie do”: limit odsetek nadal obowiązuje za ten rok.',
    'related.remove.button': 'Usuń to oznaczenie',
    'related.remove.ask': 'Usunąć oznaczenie: {party}?',
    'related.remove.ended': 'Tylko jeśli nigdy nie było powiązania. Rodzaj powiązania i daty zostaną usunięte. Jeśli powiązanie się skończyło, zachowaj oznaczenie i wypełnij pole „Powiązanie do”.',
    'related.remove.yes': 'Usuń oznaczenie',
    'related.remove.no': 'Zachowaj',
    'related.saved.marked': 'Zapisano: {party} jest oznaczony jako powiązany. Zarejestrowano jako {id}.',
    'related.saved.added': 'Zapisano: {party} dodano i oznaczono jako powiązany. Zarejestrowano jako {id}.',
    'related.saved.removed': 'Zapisano: {party} nie jest już oznaczony jako powiązany. Zarejestrowano jako {id}.',
    'related.stale': 'Nie udało się ponownie odczytać strony, więc lista poniżej jest sprzed zapisu.',
    'related.backToCit': 'Wróć do zeznania CIT',
    'related.r.party': 'Wpisz nazwę podmiotu.',
    'related.r.noParty': 'Nie ma klienta ani dostawcy o nazwie {party}. Wybierz z listy albo dodaj.',
    'related.r.similar': '{other} ma już tę nazwę, różnią się tylko wielkość liter lub odstępy. Wybierz z listy.',
    'related.r.lead': '{other} to otwarty lead. Poproś agenta o przekształcenie go w klienta, a potem wybierz go tutaj.',
    'related.r.relationship': 'Zaznacz co najmniej jedno powiązanie.',
    'related.r.date': 'Podaj datę w formacie RRRR-MM-DD albo zostaw puste.',
    'related.r.until': '„Powiązanie do” jest wcześniejsze niż „Powiązanie od”. Popraw jedną z dat.',
    'related.group.ownership': 'Własność',
    'related.group.money': 'Pożyczki i przeniesienia',
    'related.group.people': 'Kto zarządza',
    'related.group.branches': 'Zakłady i banki',
    'related.rel.dHelp': 'Nie dotyczy (d): banku lub innej instytucji kredytowej, która nie uczestniczy w zarządzaniu pożyczkobiorcą, kontroli nad nim ani w jego kapitale i nie podlega wspólnej z nim kontroli; ani organizacji w całości należącej do państwa, zajmującej się obrotem długami i bez takiego udziału.',
    'citReturn.cap.none': 'Limit kosztów odsetek nie jest pokazany, bo na ten rok nie oznaczono żadnego podmiotu powiązanego.',
    'citReturn.cap.except': 'Kiedy limit nie obowiązuje',
    'related.rel.a': '(a) Posiada, bezpośrednio lub pośrednio, co najmniej 25% kapitału wniesionego spółki, albo odwrotnie',
    'related.rel.b': '(b) Ten sam podmiot trzeci posiada, bezpośrednio lub pośrednio, co najmniej 25% kapitału wniesionego obu spółek',
    'related.rel.c': '(c) Największy akcjonariusz spółki, posiadający bezpośrednio lub pośrednio co najmniej 10% jej akcji, albo odwrotnie',
    'related.rel.d': '(d) Udziela spółce pożyczek lub poręczeń, albo odwrotnie: dług wobec pożyczkodawcy lub poręczyciela to co najmniej 25% kapitału wniesionego pożyczkobiorcy i ponad połowa jego zadłużenia średnio- i długoterminowego',
    'related.rel.dd': '(đ) Powołuje ponad połowę osób zarządzających spółką lub ją kontrolujących albo jedną osobę decydującą o jej polityce finansowej lub działalności, albo odwrotnie',
    'related.rel.e': '(e) Ten sam podmiot trzeci powołał ponad połowę osób zarządzających w obu spółkach albo w każdej z nich jedną osobę decydującą o polityce finansowej lub działalności',
    'related.rel.g': '(g) Obie spółki są zarządzane lub kontrolowane przez osoby ze sobą spokrewnione lub spowinowacone',
    'related.rel.h': '(h) Jedna jest centralą, a druga jej stałym zakładem, albo obie są stałymi zakładami tej samej zagranicznej organizacji lub osoby',
    'related.rel.i': '(i) Kontrolowana przez tę samą osobę fizyczną co spółka, przez jej kapitał lub bezpośredni udział w zarządzaniu',
    'related.rel.k': '(k) Każdy inny przypadek, gdy faktycznie zarządza spółką, kontroluje ją lub za nią decyduje, albo odwrotnie',
    'related.rel.l': '(l) W okresie podatkowym: przeniesienie co najmniej 25% kapitału wniesionego spółki; albo pieniądze lub rzeczy o wartości co najmniej 10% tego kapitału pożyczone osobie zarządzającej spółką lub ją kontrolującej albo członkowi jej rodziny, lub od nich',
    'related.rel.m': '(m) Instytucja kredytowa, której spółka jest podmiotem zależnym, kontrolującym lub stowarzyszonym, albo odwrotnie',
    'related.rel.de': '(đ) lub (e): wybierz jedną',
    // issue 109 (task vn11): the contractor tax return 01/NTNN, by month.
    'nav.contractorReturn': 'Deklaracja podatku od wykonawców (01/NTNN)',
    'nav.about.contractorReturn': 'Podatek pobrany od zagranicznych wykonawców w miesiącu, z ksiąg.',
    'fctTerms.backToReturn': 'Wróć do deklaracji podatku od wykonawców',
    'fctReturn.title': 'Deklaracja podatku od wykonawców (01/NTNN)',
    'fctReturn.intro': 'Podatek do pobrania od zagranicznych wykonawców od płatności w miesiącu.',
    'fctReturn.basis': 'Formularz składa się od każdej płatności, a termin złożenia i zapłaty podatku to 10 dni po niej. Nie czekaj do końca miesiąca: zapytaj księgowego przed zapłatą.',
    'fctReturn.basisMonth': 'Jeśli firma zarejestrowała rozliczanie miesięczne, termin obu to {date}.',
    'fctReturn.monthWith': '{month} · są płatności lub podatek',
    'fctReturn.empty': 'Brak płatności dla zagranicznych wykonawców: {month}.',
    'fctReturn.noneMarked': 'Żaden dostawca nie jest oznaczony jako zagraniczny wykonawca.',
    'fctReturn.openContractors': 'Otwórz stronę Wykonawcy zagraniczni',
    'fctReturn.latest': 'Przejdź do ostatniego miesiąca z płatnościami: {month}',
    'fctReturn.total': 'Podatek za {month}',
    'fctReturn.vat': 'VAT',
    'fctReturn.cit': 'CIT',
    'fctReturn.sum': 'Razem',
    'fctReturn.noTotal': 'Nie ma jeszcze sumy: żaden wykonawca opłacony w tym miesiącu nie ma ustalonych wszystkich warunków.',
    'fctReturn.without': 'Bez: {names}. Część warunków nie jest ustalona.',
    'fctReturn.withoutCount.one': 'Bez {count} wykonawcy: część warunków nie jest ustalona.',
    'fctReturn.withoutCount.few': 'Bez {count} wykonawców: część warunków nie jest ustalona.',
    'fctReturn.withoutCount.many': 'Bez {count} wykonawców: część warunków nie jest ustalona.',
    'fctReturn.withoutCount.other': 'Bez {count} wykonawcy: część warunków nie jest ustalona.',
    'fctReturn.booksDiffer': 'W księgach podatek jest inny: {party}.',
    'fctReturn.low': 'Podatek za {party} może być za niski: w księgach tego miesiąca nie ma całego podatku.',
    'fctReturn.lowWhy': 'Cena zawiera podatki, więc podatek liczy się od zapłaconej kwoty i podatku zapisanego w tym miesiącu. Jeśli część jest w zapisie z innego miesiąca, kwoty tutaj są za niskie.',
    'fctReturn.lowNext': 'Poszukaj zapisu podatku tego wykonawcy w następnym miesiącu. Jeśli tam jest, zapytaj księgowego, które kwoty zgłosić. Jeśli go nie ma, a warunki są poprawne, poproś agenta o zapisanie brakującego podatku.',
    'fctReturn.high': 'Podatek za {party} może być za wysoki: w księgach tego miesiąca jest więcej podatku, niż wynika z tych kwot.',
    'fctReturn.highWhy': 'Cena zawiera podatki, więc podatek liczy się od zapłaconej kwoty i podatku zapisanego w tym miesiącu. Jeśli część tego podatku dotyczy płatności z innego miesiąca, kwoty tutaj są za wysokie.',
    'fctReturn.taxOnly': '{party} ma w tym miesiącu zapisany podatek, ale nie ma płatności, więc te kwoty nie dotyczą całej płatności.',
    'fctReturn.taxOnlyWhy': 'To zapewne podatek od płatności z innego miesiąca, a kwoty tamtego miesiąca są wtedy za niskie. Zapytaj księgowego, do której deklaracji należy.',
    'fctReturn.lowNextNet': 'Podatek może być w zapisie z innego miesiąca. Najpierw poszukaj go tam, żeby nie zapisać go dwa razy. Jeśli go tam nie ma, a warunki są poprawne, poproś agenta o zapisanie brakującego podatku.',
    'fctReturn.taxOnlyNextNet': 'To zapewne podatek od płatności z innego miesiąca, więc zapis może być poprawny. Zapytaj księgowego, zanim go zmienisz.',
    'fctReturn.loose': 'Na koncie {account} jest też podatek bez wskazanego wykonawcy, więc ta suma może być za niska.',
    'fctReturn.reinsurer': 'Jeśli {party} to reasekurator, jego podatek nie należy do tego formularza: składa się go co kwartał na 01/TBH, a ta suma jest za wysoka.',
    'fctReturn.see': 'Zobacz dlaczego',
    'fctReturn.seeFor': 'Zobacz dlaczego: {party}',
    'fctReturn.leftOut': 'Poza deklaracją, dopóki warunki nie są ustalone:',
    'fctReturn.leftOutOne': '{party}, zapłacono {paid}. Nieustalone: {missing}.',
    'fctReturn.decide': 'Ustal',
    'fctReturn.decideFor': 'Ustal: {party}',
    'fctReturn.ownerDecides': 'Ustala to właściciel.',
    'fctReturn.missing.vatGroup': 'stawka VAT',
    'fctReturn.missing.citLine': 'stawka CIT',
    'fctReturn.missing.priceIncludesTax': 'czy cena zawiera podatki',
    'fctReturn.missing.treatyCitReliefPercent': 'ulga z umowy podatkowej',
    'fctReturn.col.5': 'Zapłacono wykonawcy',
    'fctReturn.col.6': 'Data płatności',
    'fctReturn.col.7': 'Podstawa VAT',
    'fctReturn.col.8': 'Stawka VAT',
    'fctReturn.col.9': 'VAT',
    'fctReturn.col.10': 'Podstawa CIT',
    'fctReturn.col.11': 'Stawka CIT',
    'fctReturn.col.12': 'Ulga w CIT z umowy podatkowej',
    'fctReturn.col.13': 'CIT',
    'fctReturn.col.14': 'Podatek razem',
    'fctReturn.grossedUp': 'Cena nie zawiera podatków, więc dodano je do zapłaconej kwoty.',
    'fctReturn.ties': 'W księgach jest ten sam podatek: VAT {vat} na {vatAccount}, CIT {cit} na {citAccount}.',
    'fctReturn.differs.vat': 'VAT: w księgach na {account} jest {books}, a w tej deklaracji {expected}.',
    'fctReturn.differs.cit': 'CIT: w księgach na {account} jest {books}, a w tej deklaracji {expected}.',
    'fctReturn.differs.next': 'Najpierw sprawdź warunki. Jeśli są poprawne, część podatku może dotyczyć płatności z innego miesiąca: sprawdź to, zanim poprosisz agenta o poprawienie zapisu. Jeśli nie wiadomo, co jest błędne, zapytaj księgowego.',
    'fctReturn.withheldIn': 'Podatek w księgach jest w',
    'fctReturn.withheldNowhere': 'W tym miesiącu żaden zapis nie pobiera podatku od tego wykonawcy.',
    'fctReturn.changedSince': 'Te warunki zmieniono {date}, po zakończeniu tego miesiąca. Jeśli deklaracja jest już złożona, kwoty tutaj mogą być inne niż złożone.',
    'fctReturn.terms': 'Zobacz warunki',
    'fctReturn.termsFor': 'Zobacz warunki: {party}',
    'fctReturn.idle': 'Bez płatności w tym miesiącu: {names}.',
    'fctReturn.look.unattributed': '({date}) zapisuje {amount} na {account} bez wykonawcy. Jeśli to podatek wykonawcy, poproś agenta o poprawienie zapisu, aby wskazywał wykonawcę.',
    'fctReturn.look.shared': '({date}) rozlicza razem: {names}, więc kwoty są dzielone między nich proporcjonalnie. Osobny zapis dla każdego wykonawcy daje dokładne kwoty.',
    'fctReturn.look.rateChanged': 'ma zmieniony kurs VND. Kwoty tutaj używają nowego.',
    'fctReturn.look.possible': 'Dostawcy opłaceni w walucie innej niż dong i nieoznaczeni jako wykonawcy. Zakup towarów z zagranicy często nie jest pracą wykonawcy: oznacz tylko tych, od których pobierasz podatek.',
    'fctReturn.form.unit': 'w dongach',
    'fctReturn.form.1': 'Wykonawca',
    'fctReturn.form.2': 'Numer podatkowy w Wietnamie (jeśli jest)',
    'fctReturn.form.contract': 'Umowa',
    'fctReturn.form.3': 'Numer',
    'fctReturn.form.4': 'Data',
    'fctReturn.form.work': 'VAT: {vat}. CIT: {cit}.',
    'fctReturn.basisOpen': 'Deklaracja każdej płatności jest niżej, pod jej datą.',
    'fctReturn.basisMonthNot': 'Daty pod płatnościami wtedy nie obowiązują.',
    'fctReturn.dueByMonth': 'Firma rozlicza się miesięcznie: termin złożenia formularza i zapłaty podatku za ten miesiąc to {date}.',
    'fctReturn.holiday': 'Te terminy omijają już weekendy. Święto też przesuwa termin na następny dzień roboczy.',
    'fctReturn.due': 'Termin {date}',
    'fctReturn.wasDue': 'Termin minął {date}',
    'fctReturn.ownReturn': 'Deklaracja tej płatności',
    'fctReturn.ownReturnFor': 'Deklaracja tej płatności: {name}',
    'fctReturn.noFiguresYet': 'Jeszcze bez kwot',
    'fctReturn.elsewhere': 'Nieliczone tutaj, bo reasekurację deklaruje się kwartalnie na innym formularzu, 01/TBH: {names}. Pacioli nie przygotowuje tego formularza.',
    'fctReturn.onlyElsewhere': 'W okresie {month} nic nie należy do tego formularza.',
    'fctReturn.answer': 'Wskaż, czy tak jest',
    'fctReturn.answerFor': 'Wskaż, czy to reasekuracja: {party}',
    'fctReturn.accountant': 'Dla księgowego:',
    'fctReturn.accountant.columns': 'Kolumny (2)–(4) są tu puste: numer podatkowy wykonawcy w Wietnamie oraz numer i data umowy.',
    'fctReturn.accountant.kinds': 'Wykonawca z kilkoma rodzajami działalności potrzebuje wiersza dla każdego.',
    'fctReturn.accountant.airlines': 'Zagraniczne linie lotnicze i żeglugowe mają własne formularze (01/HKNN, 01/VTNN).',
    'fctReturn.accountant.final': 'Po zakończeniu umowy deklaracja końcowa (02/NTNN) jest potrzebna tylko wtedy, gdy podatek się zmienił.',
    'fctReturn.payment': 'Płatność',
    'fctReturn.payment.intro': 'Podatek do potrącenia od zagranicznych wykonawców, którym zapłacono tą płatnością.',
    'fctReturn.payment.total': 'Podatek od tej płatności',
    'fctReturn.payment.due': 'Termin złożenia formularza i zapłaty podatku od tej płatności to {date}.',
    'fctReturn.payment.wasDue': 'Termin złożenia formularza i zapłaty podatku od tej płatności minął {date}.',
    'fctReturn.payment.byMonth': 'Firma rozlicza się miesięcznie, więc ta płatność należy do deklaracji za {month}, z terminem {date}.',
    'fctReturn.payment.ifMonth': 'Jeśli firma zarejestrowała rozliczanie miesięczne, płatność należy do deklaracji miesięcznej.',
    'fctReturn.payment.onlyElsewhere': 'Ta płatność nie należy do tego formularza.',
    'fctReturn.payment.noTotal': 'Nie ma jeszcze sumy: część warunków nie jest ustalona.',
    'fctReturn.payment.notCompared': 'Te kwoty wynikają z tego, co zapłacono. Nie są porównane z księgami, bo księgi nie mówią, której płatności dotyczy podatek w {names}.',
    'fctReturn.withoutFigures': 'Bez {party}: nie ma jeszcze kwot dla tej płatności.',
    'fctReturn.noFigures.title': 'Nie ma jeszcze kwot dla tej płatności',
    'fctReturn.noFigures.byMonth': 'Ta płatność nie ma własnych kwot i ich nie potrzebuje',
    'fctReturn.noFigures.apart': 'Cena {party} zawiera podatki, a księgi nie mówią, której płatności dotyczy podatek w tych zapisach.',
    'fctReturn.noFigures.none': 'Cena {party} zawiera podatki, a w tym miesiącu nie zapisano podatku od tej płatności. Bez niego nie da się wyliczyć podatku.',
    'fctReturn.noFigures.payment': 'Płatność:',
    'fctReturn.noFigures.others': 'Inne płatności w tym miesiącu bez podatku:',
    'fctReturn.noFigures.tax': 'Zapisy podatku:',
    'fctReturn.noFigures.file': 'Aby złożyć deklarację:',
    'fctReturn.noFigures.see': 'Aby zobaczyć tu kwoty:',
    'fctReturn.noFigures.file.apart': 'zapytaj księgowego, której płatności dotyczy podatek. Może wypełnić formularz na podstawie tych zapisów.',
    'fctReturn.noFigures.file.none': 'zapytaj księgowego, co złożyć. Może wypełnić formularz na podstawie tego zapisu.',
    'fctReturn.noFigures.see.apart': 'gdy już wiesz, poproś agenta o zapisanie każdej płatności z jej własnym podatkiem w jednym zapisie. Najpierw trzeba anulować te zapisy, a właściciel zatwierdza każdy krok.',
    'fctReturn.noFigures.see.none': 'najpierw poszukaj zapisu podatku w następnym miesiącu, aby nie zapisać go dwa razy. Potem poproś agenta o zapisanie płatności i jej podatku w jednym zapisie. Najpierw trzeba anulować istniejące zapisy, a właściciel zatwierdza każdy krok.',
    'fctReturn.noFigures.closed': 'Księgi za te dni są zamknięte, więc właściciel musi je najpierw otworzyć.',
    'fctReturn.gone': '{name} nie jest płatnością dla zagranicznego wykonawcy w okresie {month}. Mogła zostać anulowana.',
    'fctReturn.toMonth': 'Zobacz {month}',
    'fctReturn.form.payment': 'Jedna płatność: {name} z {date}. Termin złożenia formularza i zapłaty podatku to {due}.',
    'fctReturn.declares': 'Ustaw, jak firma składa deklaracje',
    'fctReturn.byMonth.title': 'Jak firma składa deklaracje',
    'fctReturn.byMonth.each': 'Od każdej płatności. Taka jest zasada, chyba że firma zarejestrowała rozliczanie miesięczne.',
    'fctReturn.byMonth.in': 'Miesięcznie, za:',
    'fctReturn.byMonth.since': 'od: {month}',
    'fctReturn.byMonth.others': 'Pozostałe miesiące deklaruje się od każdej płatności.',
    'fctReturn.byMonth.changeFor': 'Zmień sposób składania deklaracji',
    'fctReturn.byMonth.help': 'Wybierz to tylko wtedy, gdy firma zarejestrowała w urzędzie rozliczanie miesięczne. Zmienia to terminy na tej stronie, a nie podatek.',
    'fctReturn.byMonth.none': 'Deklarowane od każdej płatności.',
    'fctReturn.byMonth.row': 'Miesiące rozliczane miesięcznie, {n}',
    'fctReturn.byMonth.from': 'Pierwszy miesiąc',
    'fctReturn.byMonth.stop': 'Ostatni miesiąc',
    'fctReturn.byMonth.pick': 'Wybierz miesiąc',
    'fctReturn.byMonth.still': 'Nadal miesięcznie',
    'fctReturn.byMonth.add': 'Firma rozlicza się miesięcznie',
    'fctReturn.byMonth.again': 'Później zaczęła ponownie',
    'fctReturn.byMonth.remove': 'Usuń',
    'fctReturn.byMonth.removeFor': 'Usuń miesiące {n}',
    'fctReturn.byMonth.saved': 'Zapisano. Terminy na tej stronie już to uwzględniają. Numer zapisu: {id}.',
    'fctReturn.byMonth.same': 'Nic się nie zmieniło.',
    'fctReturn.link.title': 'Której płatności dotyczy ten podatek?',
    'fctReturn.link.entry': '{date}: VAT {vat}, CIT {cit}',
    'fctReturn.link.help': 'Wskaż, za którą płatność na rzecz wykonawcy każdy zapis podatku zawiera podatek. Deklaracja policzy wtedy ten podatek dla tej płatności.',
    'fctReturn.link.several': 'Jedna płatność może mieć kilka zapisów podatku, jeśli podatek zapisano w częściach.',
    'fctReturn.link.openOther': 'Otwórz deklarację dla {name}',
    'fctReturn.link.openEntry': 'Otwórz {name}',
    'fctReturn.link.open': 'Otwórz zapis',
    'fctReturn.link.thisPayment': '(ta płatność)',
    'fctReturn.link.paid': 'Zapłacono {date}: {paid}',
    'fctReturn.link.neither': 'Żadna lub nie wiem',
    'fctReturn.link.neitherNow': 'Żadna: usuń powiązanie',
    'fctReturn.link.refused': 'Nie zapisano dla {entry}: ten zapis lub jego płatność właśnie się zmieniły. Odśwież stronę, aby zobaczyć, co można teraz powiązać.',
    'fctReturn.link.readAgain': 'Odśwież stronę',
    'fctReturn.link.stillOpen': 'Dla {names} nie wskazano jeszcze płatności.',
    'fctReturn.link.refusedAfter': '{error} Zapisane przed tym: {names}.',
    'fctReturn.link.saveAll': 'Zapisz wszystko',
    'fctReturn.link.postsNothing': 'Tylko właściciel może to zapisać. Nic nie księguje i nie zmienia żadnego zapisu, ale może zmienić kwoty tego miesiąca.',
    'fctReturn.link.staleHere': 'Powiązanie zapisane {date} dla {entry} już nie obowiązuje: {why}. Nie jest używane.',
    'fctReturn.link.someDay': 'wcześniej',
    'fctReturn.link.why.withholdingGone': '{entry} anulowano lub nie jest już zaksięgowany w tych miesiącach',
    'fctReturn.link.why.paymentGone': '{payment} anulowano lub nie jest już zaksięgowana w tych miesiącach',
    'fctReturn.link.why.notOnlyTax': '{entry} nie zawiera już wyłącznie podatku {party}',
    'fctReturn.link.why.notPaying': '{payment} nie jest już płatnością na rzecz {party}',
    'fctReturn.link.why.dates': 'data {entry} nie mieści się już między dniem {payment} a końcem następnego miesiąca',
    'fctReturn.link.below': 'wskaż poniżej, której płatności dotyczy każdy zapis podatku.',
    'fctReturn.link.ownerSays': 'właściciel może wskazać na tej stronie, której płatności dotyczy podatek.',
    'fctReturn.link.cannot.pays': '{name} jest też płatnością na rzecz wykonawcy, więc nie można go powiązać z inną płatnością.',
    'fctReturn.link.cannot.shared': '{name} zawiera podatek kilku wykonawców, więc powiązanie by go podzieliło.',
    'fctReturn.link.cannot.before': '{name} ma datę wcześniejszą niż ta płatność, więc nie może zawierać jej podatku.',
    'fctReturn.link.cannot.elsewise': '{name} nie można powiązać z tą płatnością.',
    'fctReturn.link.cannotThen': 'Dla niego: gdy już wiesz, poproś agenta o zapisanie każdej płatności z jej własnym podatkiem w jednym zapisie. Najpierw trzeba anulować te zapisy, a właściciel zatwierdza każdy krok.',
    'fctReturn.link.b': 'Jej podatek jest w {entry}, jak wskazano {date}.',
    'fctReturn.link.changeFor': 'Zmień zapis z podatkiem dla {name}',
    'fctReturn.link.moved.in': 'Zmienione przez powiązanie zapisane {date}: {entry}, zaksięgowany {posted}, zawiera podatek za {payment}, zapłaconą {paid}, więc liczy się tutaj, a nie w {other}.',
    'fctReturn.link.moved.out': 'Zmienione przez powiązanie zapisane {date}: {entry}, zaksięgowany tutaj {posted}, zawiera podatek za {payment}, zapłaconą {paid}, więc liczy się w {other}, a nie tutaj.',
    'fctReturn.link.vatStays': 'Jego VAT zostaje w deklaracji VAT za {month}, miesiąc pobrania, więc obie deklaracje pokazują ten VAT w różnych miesiącach.',
    'fctReturn.link.filedBefore': 'Jeśli deklaracja za ten miesiąc została złożona przed tym dniem, zapytaj księgowego, czy potrzebna jest korekta.',
    'fctReturn.link.lost': 'Powiązanie zapisane {date} między {entry} a {payment} już nie obowiązuje: {why}. Deklaracja go nie używa.',
    'fctReturn.link.line': 'Podatek w {entry}, jak wskazano',
    'fctReturn.link.lineMoved': 'Podatek w {entry}, zaksięgowany {date}, jak wskazano',
    'fctReturn.link.lineLost': 'Powiązanie z {entry} już nie obowiązuje',
    'fctReturn.link.savedHere': 'Zapisano: podatek w {entry} dotyczy tej płatności. Zapisano jako {id}.',
    'fctReturn.link.savedElsewhere': 'Zapisano: podatek w {entry} dotyczy {payment}. Zapisano jako {id}.',
    'fctReturn.link.savedRemoved': 'Zapisano: podatek w {entry} nie jest już powiązany z płatnością. Zapisano jako {id}.',
    'fctReturn.link.savedSame': 'Nic się nie zmieniło dla {entry}.',
    'fctReturn.link.stillNone': 'Ta płatność nadal nie ma kwot.',
    'fctReturn.byMonth.r.from': 'Wybierz pierwszy miesiąc.',
    'fctReturn.byMonth.r.order': 'Ostatni miesiąc nie może być przed pierwszym.',
    'fctReturn.byMonth.r.again': 'Można zacząć ponownie dopiero po co najmniej jednym miesiącu deklarowanym od każdej płatności.',
    'fctReturn.byMonth.r.months': 'Pacioli nie może zapisać tych miesięcy. Sprawdź pierwszy i ostatni miesiąc.',
    // issue 111 (task vn11): the Foreign contractors page.
    'nav.contractorTax': 'Wykonawcy zagraniczni',
    'nav.about.contractorTax':
      'Zagraniczni dostawcy, od których pobierasz podatek, i warunki jego obliczania.',
    'fctTerms.title': 'Wykonawcy zagraniczni',
    'fctTerms.intro':
      'Zagraniczni dostawcy, od których pobierasz podatek, i warunki, według których jest obliczany.',
    'fctTerms.preview':
      'Podgląd: wietnamski księgowy musi sprawdzić warunki i podatek, zanim ich użyjesz.',
    'fctTerms.notVietnam':
      'Podatek od wykonawców zagranicznych dotyczy firm w Wietnamie; ta firma nie jest w Wietnamie.',
    'fctTerms.rateUsed':
      'Dla faktury w innej walucie Pacioli oblicza ten podatek po kursie płatności. Sprawdzamy, czy deklaracja wymaga innego kursu: zapytaj księgowego przed złożeniem.',
    'fctTerms.vatCut':
      'Za 2026 rok VAT jest liczony według pełnej stawki. Nie wiadomo na pewno, czy czasowa obniżka VAT dotyczy wykonawcy, od którego podatek jest potrącany: zapytaj swojego księgowego.',
    'fctTerms.notVndBooks':
      'Księgi są w {currency}, więc Pacioli nie przygotowuje tego podatku przy płatności. Deklaracje nadal korzystają z tych warunków.',
    'fctTerms.marked': 'Wykonawcy, od których pobierasz podatek',
    'fctTerms.none': 'Nie pobierasz jeszcze podatku od żadnego dostawcy.',
    'fctTerms.col.party': 'Dostawca',
    'fctTerms.col.vat': 'VAT',
    'fctTerms.col.cit': 'CIT',
    'fctTerms.col.price': 'Cena umowna',
    'fctTerms.col.relief': 'Ulga w CIT',
    'fctTerms.col.actions': 'Działania',
    'fctTerms.price.includes': 'Zawiera podatki',
    'fctTerms.price.excludes': 'Nie zawiera podatków',
    'fctTerms.price.excludesOn':
      'Nie zawiera podatków; ponoszone przez firmę na koncie {account}',
    'fctTerms.note.undecided':
      'Dopóki tego nie ustalisz, podatek nie jest przygotowywany przy płatnościach, a wykonawca jest pomijany w deklaracjach.',
    'fctTerms.note.account':
      'Dopóki nie wybierzesz konta na podatek ponoszony przez firmę, podatek nie jest przygotowywany przy płatnościach.',
    'fctTerms.note.kind': 'Nie ustalono jeszcze, czy to reasekuracja. Reasekurację deklaruje się na innym formularzu (01/TBH), a do czasu ustalenia podatek jest liczony na 01/NTNN.',
    'fctTerms.note.reinsurance': 'Reasekuracja: podatek deklaruje się kwartalnie na 01/TBH, a nie w deklaracji podatku od wykonawców. Pacioli nie przygotowuje 01/TBH.',
    'fctTerms.changed': 'Zmiana {date}: {who}.',
    'fctTerms.changedWhy': 'Zmiana {date}, {who}: {why}',
    'fctTerms.changedByAgent': 'Zmiana {date}, agent {who}.',
    'fctTerms.changedByAgentWhy': 'Zmiana {date}, agent {who}: {why}',
    'fctTerms.others':
      'Inni dostawcy, którzy mogą być wykonawcami zagranicznymi',
    'fctTerms.othersHelp':
      'Nieoznaczeni, ale pobrano od nich VAT, są na liście w deklaracji VAT, mają zapisane warunki albo zapłacono im w walucie obcej.',
    'fctTerms.why.withheld': 'Pobrano VAT',
    'fctTerms.why.onVatReturn': 'Na liście w deklaracji VAT',
    'fctTerms.why.currency': 'Zapłacono w {currency}',
    'fctTerms.showAll': 'Pokaż wszystkich ({count})',
    'fctTerms.mark': 'Oznacz',
    'fctTerms.markFor': 'Oznacz: {party}',
    'fctTerms.change': 'Zmień',
    'fctTerms.changeFor': 'Zmień: {party}',
    'fctTerms.markOther': 'Oznacz innego dostawcę',
    'fctTerms.ownerOnly': 'Tylko właściciel zmienia te warunki.',
    'fctTerms.f.title': 'Warunki: {party}',
    'fctTerms.f.party': 'Dostawca',
    'fctTerms.f.withhold': 'Czy pobierasz podatek, gdy im płacisz?',
    'fctTerms.f.yes': 'Tak',
    'fctTerms.f.no': 'Nie',
    'fctTerms.f.vat': 'Stawka VAT',
    'fctTerms.f.cit': 'Stawka CIT',
    'fctTerms.f.undecided': 'Jeszcze nieustalone',
    'fctTerms.f.kind': 'Czy to reasekuracja?',
    'fctTerms.f.reinsurance': 'Tak, reasekuracja',
    'fctTerms.f.securitiesTransfer': 'Nie, zbycie papierów wartościowych',
    'fctTerms.f.kindHelp': 'Stawka jest taka sama. Reasekurację deklaruje się kwartalnie na innym formularzu, 01/TBH, którego Pacioli nie przygotowuje.',
    'fctTerms.f.price': 'Cena umowna',
    'fctTerms.f.includes': 'Zawiera podatki (wykonawca otrzymuje mniej)',
    'fctTerms.f.excludes': 'Nie zawiera podatków (firma płaci je dodatkowo)',
    'fctTerms.f.account': 'Konto na podatek ponoszony przez firmę',
    'fctTerms.f.relief': 'Ulga w CIT z umowy międzynarodowej, w procentach',
    'fctTerms.f.reliefHelp':
      'Zostaw 0, jeśli nie złożono zawiadomienia o zastosowaniu umowy dla wykonawcy.',
    'fctTerms.f.why': 'Dlaczego (opcjonalnie)',
    'fctTerms.f.posted':
      'Zaksięgowane płatności zachowują podatek, z którym je zaksięgowano.',
    'fctTerms.f.save': 'Zapisz',
    'fctTerms.f.cancel': 'Anuluj',
    'fctTerms.months.range': '{from}–{to}',
    'fctTerms.months.change':
      'Te deklaracje zmienią się po ponownym otwarciu: {months}.',
    'fctTerms.months.all': 'Pokaż wszystkie miesiące',
    'fctTerms.months.filed':
      'Jeśli któraś jest już złożona, najpierw zapytaj księgowego.',
    'fctTerms.saved.nothing': 'Nic się nie zmieniło.',
    'fctTerms.saved.marked':
      'Zapisano warunki: {party}. Zarejestrowano jako {id}.',
    'fctTerms.saved.unmarked':
      'Zapisano: nie pobierasz już podatku od {party}. Warunki zachowano. Zarejestrowano jako {id}.',
    'fctTerms.stale':
      'Nie udało się ponownie odczytać strony, więc warunki poniżej są sprzed zapisu.',
    'fctTerms.backToVat': 'Wróć do deklaracji VAT',
    'fctTerms.r.party': 'Wpisz nazwę dostawcy.',
    'fctTerms.r.noParty': 'Nie ma dostawcy o nazwie {party}. Wybierz z listy.',
    'fctTerms.r.relief': 'Wpisz pełny procent od 0 do 100.',
    'fctTerms.r.account':
      'Na tym koncie nie można zapisać podatku. Wybierz inne.',
    'fctTerms.vat.goods.name': 'Towary',
    'fctTerms.vat.services.name': 'Usługi',
    'fctTerms.vat.productionTransportConstructionWithMaterials.name':
      'Produkcja, transport, usługi z towarami, budowa z materiałami',
    'fctTerms.vat.other.name': 'Inna działalność',
    'fctTerms.vat.notSubject.name': 'Nie podlega temu VAT',
    'fctTerms.cit.services.name': 'Usługi',
    'fctTerms.cit.hotelRestaurantCasinoManagement.name':
      'Zarządzanie restauracjami, hotelami, kasynami',
    'fctTerms.cit.servicesWithGoodsUnsplit.name':
      'Usługi z towarami, bez podziału wartości',
    'fctTerms.cit.goods.name': 'Towary dostarczane lub dystrybuowane w Wietnamie',
    'fctTerms.cit.royalties.name': 'Należności licencyjne',
    'fctTerms.cit.aircraftShipLease.name':
      'Najem samolotów, ich silników i części oraz statków',
    'fctTerms.cit.machineryLease.name':
      'Najem platform wiertniczych, maszyn, sprzętu i pojazdów',
    'fctTerms.cit.interest.name': 'Odsetki od pożyczek',
    'fctTerms.cit.securitiesReinsurance.name':
      'Zbycie papierów wartościowych, reasekuracja za granicą',
    'fctTerms.cit.derivatives.name': 'Finansowe usługi pochodne',
    'fctTerms.cit.capitalTransfer.name': 'Zbycie udziałów w kapitale',
    'fctTerms.cit.constructionTransportOther.name':
      'Budownictwo, transport i inna działalność',
    'fctTerms.cit.notSubject.name': 'Nie podlega temu CIT',
    'fct.contractors.setTerms': 'Ustal warunki',
    'fct.contractors.seeTerms': 'Zobacz warunki',
    'fct.contractors.setTermsFor': 'Ustal warunki: {party}',
    'fct.contractors.seeTermsFor': 'Zobacz warunki: {party}',
    'fct.contractors.title': 'Zagraniczni wykonawcy',
    'fct.contractors.nothingToInclude':
      'Nic nie zapisano: pole jest zaznaczone, ale nie ma wykonawcy do uwzględnienia (żaden nie jest oznaczony i nie zaznaczono żadnego dostawcy). Zaznacz dostawcę powyżej, jeśli jest na liście, albo odznacz pole, aby zapisać listę jako wyłączoną.',
    'fct.contractors.on': 'Wpisz VAT zagranicznych wykonawców do [23] i [24]',
    'fct.contractors.help':
      'Gdy włączone, VAT pobrany za poniższych wykonawców trafia do [23] i [24] w miesiącu poboru. Wybór obowiązuje też w kolejnych latach, dopóki go nie zmienisz.',
    'fct.contractors.lineOff':
      'wyłączone: VAT zagranicznych wykonawców nie trafia do [23] i [24]',
    'fct.contractors.lineOn': 'włączone, dla: {names}',
    'fct.contractors.lineOnMore': 'włączone, dla: {names} i jeszcze {count}',
    'fct.contractors.markedTitle':
      'Oznaczeni jako zagraniczni wykonawcy (zawsze uwzględniani, gdy włączone)',
    'fct.contractors.othersTitle':
      'Inni dostawcy z pobranym VAT (zaznacz, aby uwzględnić)',
    'fct.contractors.terms':
      'VAT {vat}%, CIT {cit}%, {price}, ulga z umowy {treaty}%',
    'fct.contractors.priceIncludes': 'cena zawiera podatki',
    'fct.contractors.priceExcludes': 'cena bez podatków (ponosisz je ty)',
    'fct.contractors.undecided':
      'Jeszcze nieustalone: {fields}. Do tego czasu jego VAT jest pominięty.',
    'fct.contractors.withheldHere': 'VAT pobrany w tym okresie',
    'fct.term.vatRate': 'stawka VAT',
    'fct.term.citRate': 'stawka CIT',
    'fct.term.price': 'czy cena zawiera podatki',
    'fct.change': 'Zmień',
    'fct.show': 'Pokaż',
    'fct.payments.title': 'Wpłaty CIT za zagranicznych wykonawców',
    'fct.payments.help':
      'Zaznacz wpłaty z konta {account}, którymi płacisz CIT pobrany od zagranicznego wykonawcy. Nie wliczają się do twoich kwartałów, progu 80% ani do pozycji G2 zeznania rocznego.',
    'fct.payments.afterYearEnd': 'zapłacone po 31 grudnia',
    'fct.payments.withParty': 'ze zobowiązaniem wobec {party}',
    'fct.payments.none':
      'W {year} żadna wpłata z konta {account} nie może nią być.',
    'fct.gone': 'Zapisane, ale już ich nie ma: {names}. Pominięto je.',
    'fct.from.saved': 'Zapisano {date}.',
    'fct.from.savedFor':
      'Zapisano dla {year}; obowiązuje w kolejnych latach, dopóki tego nie zmienisz.',
    'fct.from.none': 'Nic jeszcze nie zapisano.',
    'fct.notOwner': 'Tylko właściciel może zmienić tę listę.',
    'fct.saveAndShow': 'Zapisz i pokaż',
    'fct.saved': 'Zapisano. Zarejestrowano jako {id}.',
    'fct.unchanged': 'Nic się nie zmieniło: to już jest zapisana lista.',
    'fct.saveFailed': 'Listy nie zapisano: {why}',
    'fct.reason.contractors': 'Zapisano na stronie deklaracji VAT',
    'fct.reason.payments': 'Zapisano na stronie CIT kwartalnie',
    'fct.ofWhich': 'w tym zagraniczni wykonawcy: {amount}',
    'fct.tieEntries':
      'VAT pobrany za zagranicznych wykonawców, pominięty w [28]',
    'fct.tieEntry': '{parties}: pobrany VAT {vat}',
    'fct.chooseAbove': '{party}: zobacz wyżej, w części Zagraniczni wykonawcy',
    'fct.choosePayments':
      'Przejdź do części Wpłaty CIT za zagranicznych wykonawców',
    'fct.choosePaymentsThere':
      'Przejdź do części Wpłaty CIT za zagranicznych wykonawców na stronie CIT kwartalnie',
    'fct.issue.contractorGone':
      'Zapisany zagraniczny wykonawca już nie istnieje: {parties}. Pominięto go.',
    'fct.issue.paymentGone':
      'Zapisana wpłata CIT za wykonawcę nie jest już wpłatą z konta {account} w tym roku: {names}. Pominięto ją.',
    'vatReturn.notFilled.23choose':
      'VAT zagranicznych wykonawców nie jest uwzględniony: nie wybrano wykonawców. Wybierz ich wyżej, w części Zagraniczni wykonawcy.',
    'vatReturn.notFilled.23ask':
      'VAT zagranicznych wykonawców nie jest uwzględniony: nie wybrano wykonawców. Poproś właściciela o ich wybranie.',
    'citQuarters.issue.CIT_FCT_PAYMENTS_UNSTATED':
      'W tym roku na koncie 3334 jest CIT pobrany za zagranicznego wykonawcę, a nie wybrano wpłat, które go płacą: taka wpłata liczy się tu jako twój własny CIT, do progu 80%.',
    // issue 235 round 4 (task vn12): how often VAT/GST is filed.
    'citTrueUp.title': '{year}: CIT wyrównany do 31 grudnia',
    'citTrueUp.what':
      'CIT za rok zaksięgowany do 31 grudnia ponad cztery kwartały (Wn 821 / Ma 3334). Kalendarz podatkowy przenosi go, najwyżej do kwoty Q4, z Q4 do reszty za rok, płatnej z zeznaniem.',
    'citTrueUp.none': 'nie podano',
    'citTrueUp.stated': 'Podane przez właściciela: {amount}.',
    'citTrueUp.amount': 'Kwota (VND)',
    'citTrueUp.help':
      'Zostaw puste, jeśli brak. Zapisać może tylko właściciel.',
    'citTrueUp.save': 'Zapisz',
    'citTrueUp.saved': 'Zapisano. Zarejestrowano jako {id}.',
    'citTrueUp.same': 'Nic się nie zmieniło, więc nic nie zarejestrowano.',
    'citTrueUp.reason': 'Zapisano na stronie zeznania CIT',
    'gstF5.halves': 'Okresy sześciomiesięczne',
    'taxFiling.title': 'Jak często składa się deklarację',
    'taxFiling.titleVat': 'Jak często składa się deklarację VAT',
    'taxFiling.titleGst': 'Okres rozliczeniowy GST',
    'taxFiling.noneVat':
      'Nie zapisano. Kalendarz podatkowy nie poda terminu VAT, dopóki nie zostanie zapisane.',
    'taxFiling.noneGst':
      'Nie zapisano. Kalendarz podatkowy nie poda terminu GST, dopóki nie zostanie zapisane.',
    'taxFiling.monthly': 'Co miesiąc',
    'taxFiling.quarterly': 'Co kwartał',
    'taxFiling.periodOf': 'Okresy {n}-miesięczne',
    'taxFiling.line': '{often} od {month}',
    'taxFiling.span': '{from} do {to}',
    'taxFiling.now': '(obowiązuje teraz)',
    'taxFiling.ended': '(do {month})',
    'taxFiling.later': '(zacznie obowiązywać później)',
    'taxFiling.calendarVat':
      'Kalendarz podatkowy podaje na tej podstawie terminy VAT. VAT sprzed pierwszego miesiąca jest tam wymieniony bez terminu.',
    'taxFiling.calendarGst':
      'Kalendarz podatkowy podaje na tej podstawie terminy GST. GST sprzed pierwszego okresu jest tam wymieniony bez terminu.',
    'taxFiling.change': 'Zmień',
    'taxFiling.changeVat': 'Zmień, jak często składa się deklarację VAT',
    'taxFiling.changeGst': 'Zmień okres rozliczeniowy GST',
    'taxFiling.help':
      'Najpierw wybierz, jak często, potem od kiedy. Każdy wiersz obowiązuje do początku następnego.',
    'taxFiling.cleared':
      'Brak wierszy: zapisanie to wyczyści, a kalendarz podatkowy nie poda terminów tego podatku.',
    'taxFiling.row': 'Wiersz {n}',
    'taxFiling.oftenLabel': 'Jak często',
    'taxFiling.periodLabel': 'Okres',
    'taxFiling.pickOften': 'Wybierz',
    'taxFiling.from': 'Od',
    'taxFiling.fromThen': 'Zmiana od',
    'taxFiling.pickStart': 'Wybierz, od kiedy',
    'taxFiling.remove': 'Usuń',
    'taxFiling.removeFor': 'Usuń wiersz {n}',
    'taxFiling.add': 'Dodaj, jak często',
    'taxFiling.addChange': 'Dodaj zmianę',
    'taxFiling.r.often': 'Wybierz, jak często, dla tego wiersza.',
    'taxFiling.r.start':
      'Wybierz, od kiedy obowiązuje ten wiersz: poprzedni początek nie pasuje do częstotliwości lub do wiersza wyżej.',
    'taxFiling.reason': 'Zapisano na stronie deklaracji',
    'taxFiling.saved': 'Zapisano. Zarejestrowano jako {id}.',
    'taxFiling.same': 'Nic się nie zmieniło, więc nic nie zarejestrowano.',
    'taxFiling.save': 'Zapisz',
    'taxFiling.cancel': 'Anuluj',
  },
});
