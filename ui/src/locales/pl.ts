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
    'status.partly-posted': 'Częściowo zaksięgowane',
    'status.stale': 'Zmienione od wniosku',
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
    'lapsed.batchTitle':
      'Ten pakiet nie może już zaksięgować: jeden z jego szkiców usunięto po odmowie zaksięgowania.',
    'lapsed.what': '{document}: usunięty {at} przez {by}.',
    'lapsed.whatAt': '{document}: usunięty {at}.',
    'lapsed.batchWhole':
      'Pakiet wygasa w całości: pozostałe szkice zaksięgują się tylko w nowym pakiecie lub z nowym zatwierdzeniem.',
    'lapsed.next':
      'Decyzja i jej podpis pozostają bez zmian. Aby zaksięgować, potrzebne jest nowe zatwierdzenie.',
    'lapsed.refusals': 'Odmowy zaksięgowania:',
    'lapsed.refused': '{at}, {document}: {code}: {message}',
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
    'rnb.unattributed': 'Bez przyjęcia',
    'rnb.unattributedNone': 'Każdy zapis na koncie wynika z przyjęcia.',
    'rnb.unattributedHelp':
      'Zapisy na koncie, których nie wyjaśnia żadne przyjęcie: faktura bez przyjęcia albo polecenie księgowania.',
    'rnb.toStockTie': 'Magazyn a księga',
    // r30 (#45): a party's statement; what is overdue.
    'nav.overdue': 'Zaległości',
    // #91: donors and acknowledgment letters.
    'nav.donors': 'Darczyńcy',
    'donors.title': 'Darczyńcy',
    'donors.intro':
      'Darowizny według darczyńcy za rok kalendarzowy, wartość towarów lub usług przekazanych w zamian oraz potwierdzenia, których potrzebują darczyńcy w USA (IRS Publication 1771). Nic tutaj nie księguje ani nie zmienia dokumentów.',
    'donors.preview':
      'Wersja wstępna: do przejrzenia przez amerykańskiego doradcę podatkowego',
    'donors.year': 'Rok',
    'donors.check.title': 'Listy do wysłania',
    'donors.check.help':
      'Darowizna 250 lub więcej wymaga potwierdzenia, a darowizna powyżej 75, za którą darczyńca coś otrzymał, także ujawnienia.',
    'donors.check.ok': 'Nic do wysłania za {year}.',
    'donors.check.needsAck': 'wymaga potwierdzenia',
    'donors.check.needsDisclosure':
      'wymaga ujawnienia {value} przekazanych w zamian',
    'donors.none':
      'Brak darowizn w {year}. Poproś agenta, aby oznaczył konta przychodów z darowizn jako konta darowizn.',
    'donors.status.due': 'Do wysłania',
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
    'signedPosting.pricingTitle':
      'Księgowanie odrzuciłoby ten szkic w obecnej postaci.',
    'signedPosting.pricing':
      'Wiersze są takie same, ale cennik lub wykorzystanie punktów lojalnościowych zmieniły się od prośby: {why}. To zatwierdzenie jest nieaktualne: poproś agenta o aktualizację szkicu i ponowną prośbę o zatwierdzenie.',
    'batch.itemState.missing': 'usunięty',
    'batch.itemState.cancelled': 'anulowany',
    'batch.itemState.submitted': 'już zaksięgowany',
    'batch.itemState.changed': 'zmieniony od prośby',
    'batch.itemState.postsDifferently': 'księguje się inaczej',
    'batch.itemState.pricingChanged': 'zmiana cennika',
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
    'doc.unbalancedShort': 'Nie bilansuje się',
    'doc.cancel':
      'ANULOWANIE: zatwierdzenie zapisuje storna wszystkich pozycji poniżej.',
    'doc.post':
      'Zatwierdzenie księguje ten szkic dokładnie tak, jak go pokazano.',
    'doc.lines': 'Zapisy księgowe',
    'doc.linesIn': 'Zapisy księgowe (kwoty w {currency})',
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
    'partial.writeoff':
      'Odpisy i podatki od płatności nie są wyszczególnione w tych zapisach.',
    'partial.discount': 'Rabaty nie są wyszczególnione w tych zapisach.',
    'partial.foreign': 'Zapisy walutowe są pokazane w walucie dokumentu.',

    'field.date': 'Data',
    'field.entryType': 'Rodzaj zapisu',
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
    'field.referenceId': 'Identyfikator referencyjny',
    'field.clearanceDate': 'Data rozliczenia',
    'field.writeoff': 'Odpis',
    'field.returnAgainst': 'Zwrot do',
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
    'decide.already': 'Już rozstrzygnięte; nie można tu rozstrzygnąć ponownie.',
    'decide.notPending':
      'Status tego wniosku: {status}; rozstrzygnąć można tylko oczekujący wniosek.',

    'review.documents': 'Dokumenty',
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
    'decide.quick.keep': 'Zachowaj fakturę: nie powinna być anulowana',
    'decide.needRejectReason': 'Napisz własnymi słowami, dlaczego odrzucasz.',
    'decide.approveCancel': 'Zatwierdź anulowanie',
    'decide.keepInvoice': 'Zachowaj fakturę',
    'decide.confirmApproveCancel': 'Tak, anuluj',
    'decide.confirmKeep': 'Tak, zachowaj fakturę',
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
    'decide.needKeepReason': 'Napisz własnymi słowami, dlaczego zachowujesz fakturę.',
    'decide.keepReasonOnApprove': 'Ten powód dotyczy zachowania faktury.',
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
    'pl.compareRange':
      'Porównanie: od {from} do {to}, z okresami tak, jak podaje je serwer.',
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
    'chart.title': 'Ten rok obrotowy',
    'chart.range':
      'Od {from} do {to}, w {currency}. Z rachunku zysków i strat oraz ksiąg kont bankowych.',
    'chart.notStarted': 'Rok obrotowy jeszcze się nie zaczął.',
    'chart.incomeExpense': 'Przychody i koszty według miesięcy',
    'chart.legend': 'Legenda',
    'chart.income': 'Przychody',
    'chart.expense': 'Koszty',
    'chart.expenseHatched': 'Koszty (kreskowane)',
    'chart.figures': 'Pokaż liczby',
    'chart.month': 'Miesiąc',
    'chart.netByMonth': 'Wynik netto według miesięcy',
    'chart.netHint': 'Nad linią: zysk. Pod linią: strata.',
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
    'statement.columns': 'Kolumny',
    'statement.columns.none': 'Jedna kolumna',
    'statement.columns.monthly': 'Według miesięcy',
    'statement.columns.quarterly': 'Według kwartałów',
    'statement.columns.yearly': 'Według lat',
    'statement.columns.costCenter': 'Według centrów kosztów',
    'statement.columns.project': 'Według projektów',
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
    'home.fiscalYear': 'rok obrotowy',
    'home.waiting': 'Czeka na zatwierdzenie',
    'home.waitingCount': 'Czeka: {what}',
    'home.waitingCountChanged':
      'Czeka: {what}, w tym zmienione od wniosku: {changed}',
    'home.bankHidden.one':
      '{count} konto bankowe, na którym jeszcze nic nie ma, nie jest pokazane.',
    'home.bankHidden.few':
      '{count} konta bankowe, na których jeszcze nic nie ma, nie są pokazane.',
    'home.bankHidden.many':
      '{count} kont bankowych, na których jeszcze nic nie ma, nie jest pokazanych.',
    'home.bankHidden.other':
      '{count} konta bankowego, na którym jeszcze nic nie ma, nie jest pokazane.',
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
    'home.bank': 'Konta bankowe',
    'home.allBank': 'Wszystkie operacje bankowe',
    'home.activity': 'Ostatnie działania agenta',
    'home.allActivity': 'Wszystkie działania',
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
    'bank.truncated': 'Pokazano pierwsze {shown} z {total} pozycji.',
    // issue 109 (ui r141): the VAT return 01/GTGT page.
    'nav.vatReturn': 'Deklaracja VAT (01/GTGT)',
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
    'einv.noneForDates': 'Brak e-faktur w tych datach.',
    'einv.card.refused': 'Dostawca ją odrzucił: otwórz, by zobaczyć dlaczego.',
    'einv.card.unknown': 'Brak odpowiedzi dostawcy: otwórz, by zobaczyć, co dalej.',
    'einv.card.why': 'Zobacz dlaczego',
    'credentials.read.einvoice': 'E-faktura, {invoice}',
    'einv.title': 'E-faktury',
    'einv.heading': 'E-faktura faktury',
    'einv.back': 'Wszystkie e-faktury',
    'einv.off': 'Pacioli nie wystawia jeszcze e-faktur dla tej firmy: wystawiaj je dalej w programie dostawcy.',
    'einv.settings': 'Wystawiane przez {provider}, wzór {template}, seria {series}, dla faktur sprzedaży z datą od {from}.',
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
    'einv.reason.has-series': 'Ma już serię lub numer e-faktury: wystawiono ją gdzie indziej (zaimportowana).',
    'einv.reason.not-signed': 'Zatwierdzono ją, zanim objęło ją e-fakturowanie, więc zatwierdzenie nie obejmowało e-faktury. Wystaw ją w programie dostawcy.',
    'einv.reason.original-not-issued-here': 'To faktura korygująca do faktury, której Pacioli nie wystawił. Wystaw e-fakturę korygującą w programie dostawcy.',
    'einv.reason.original-pending': 'To faktura korygująca zaksięgowana, gdy faktura pierwotna była jeszcze wystawiana, zanim Pacioli zaczął wystawiać e-faktury korygujące. Wystaw ją w programie dostawcy.',
    'einv.reason.original-refused': 'To faktura korygująca zaksięgowana, gdy dostawca odrzucił fakturę pierwotną, więc nie ma czego korygować. Anuluj fakturę korygującą, wystaw fakturę pierwotną, a potem utwórz fakturę korygującą ponownie.',
    'einv.code.PACIOLI_NO_PROVIDER': 'Nic nie wysłano: dostawca e-faktur firmy nie jest zainstalowany w Pacioli.',
    'einv.code.PACIOLI_NO_CREDENTIALS': 'Nic nie wysłano: konto dostawcy nie jest ustawione. Zapisz nazwę użytkownika i hasło dostawcy w sekretach RealTimeX dla tej firmy jako PACIOLI_EINVOICE_MAIN_USER i PACIOLI_EINVOICE_MAIN_PASSWORD (dla kolejnej firmy jej identyfikator wielkimi literami zamiast MAIN), a potem ponów.',
    'einv.code.PACIOLI_NOT_POSTED': 'Nic nie wysłano: faktura nie jest już zaksięgowana.',
    'einv.providerSaid': 'Dostawca odpowiedział:',
    'einv.refusedTodo': 'Co zrobić: jeśli dostawca pisze o koncie lub połączeniu, popraw to i ponów. Jeśli chodzi o ustawienia e-faktur firmy (serię lub wzór), popraw je, a potem anuluj fakturę w księgach i przygotuj ją ponownie: ponowienie wysyła to, co zatwierdzono. Jeśli chodzi o samą fakturę (np. błędny NIP nabywcy), anuluj ją w księgach (nic nie wystawiono) i przygotuj ponownie z poprawnymi danymi.',
    'einv.unknownTodo': 'Gdy ponowisz, Pacioli najpierw zapyta dostawcę, czy ma tę fakturę, i wyśle ją tylko, jeśli nie: nigdy nie zostanie wystawiona dwa razy.',
    'einv.cancelledNoRetry': 'Ta faktura została anulowana w księgach, więc nie ma czego wystawiać ani ponawiać.',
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
    'vatReturn.refused.notVietnam': 'Deklaracja VAT 01/GTGT jest tylko dla wietnamskiej firmy według okólnika 133.',
    'vatReturn.ticked': 'Tak (zaznaczone)',
    'vatReturn.notTicked': 'Nie',
    'vatReturn.period': '{declares}, {from} – {to}, w {currency}',
    'vatReturn.col.indicator': 'Pozycja',
    'vatReturn.col.label': 'Treść',
    'vatReturn.col.value': 'Kwota',
    'vatReturn.source.ledger': 'Z księgi (1331 minus 33311 w dniu przed okresem)',
    'vatReturn.source.stated': 'Jak podano',
    'vatReturn.source.statedOver': 'Jak podano (księga daje {amount})',
    'vatReturn.secondary': 'Źródło wtórne',
    'vatReturn.secondaryTitle': 'Pozycje ze źródła wtórnego',
    'vatReturn.secondaryWhy': '{lines} obejmują sprzedaż według stawki 8% (netto {net}, VAT {vat}) z obniżonym podatkiem: wzór nie ma pozycji 8%. To ujęcie opiera się na źródle wtórnym (poradnik praktyczny), nie na podpisanym tekście: sprawdź je.',
    'vatReturn.notFilledTitle': 'Czego księgi nie mówią (niewypełnione)',
    'vatReturn.notFilled.23a': 'Import: księgi nie oznaczają zakupu z importu, a VAT zapłacony przy imporcie (33312) nie jest na żadnej fakturze zakupu, więc widać go jako różnicę w księdze na 1331.',
    'vatReturn.notFilled.32b': 'Sprzedaż nieliczona do podstawy VAT (uwaga 3): księgi jej nie wyodrębniają, więc 0 w [27].',
    'vatReturn.notFilled.34a': 'Sprzedaż poza zakresem ustawy o VAT (uwaga 4): księgi jej nie wyodrębniają, więc 0 w [34].',
    'vatReturn.ledgerTitle': 'Uzgodnienie z księgą',
    'vatReturn.ties': 'Zgodne z księgą',
    'vatReturn.differs': 'Różni się od księgi',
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
    'vatReturn.issue.ledgerDiffers': 'Księga różni się od deklaracji: zobacz uzgodnienie z księgą.',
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
    'orgType.tt133': 'Małe lub średnie przedsiębiorstwo (okólnik 133/2016)',
    'orgType.tt99': 'Przedsiębiorstwo według okólnika 99/2025',
    'orgType.micro': 'Mikroprzedsiębiorstwo (okólnik 58/2026)',
    'orgType.household': 'Działalność gospodarstwa domowego (okólnik 152/2025)',
    'orgType.cooperative': 'Spółdzielnia (okólnik 71/2024)',
    'orgType.sole-proprietor': 'Jednoosobowa działalność lub jednoosobowa LLC',
    'orgType.partnership': 'Spółka osobowa lub wieloosobowa LLC',
    'orgType.s-corp': 'Spółka typu S (S corporation)',
    'orgType.c-corp': 'Spółka typu C (C corporation)',
    'orgType.nonprofit': 'Organizacja non-profit',
    'setup.orgType': 'Rodzaj organizacji',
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
    'settings.orgType.state': 'Teraz: {type}',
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
    'forms.statement.trialBalanceTT133': 'zestawienie obrotów i sald (TT133)',
    'forms.tie.columns': 'Wiersz {line}: {leftColumn} to {leftAmount}, a {rightColumn} to {rightAmount}, różnica {difference}.',
    'forms.pdf': 'Zapisz jako PDF',
    'credentials.read.form': 'Formularz sprawozdawczy {form}',
    'credentials.read.formPdf': 'Formularz sprawozdawczy {form} (PDF)',
    'nav.pitReturn': 'Deklaracja PIT (05/KK-TNCN)',
    'nav.citQuarters': 'CIT kwartalnie',
    'pitReturn.title': 'Deklaracja PIT 05/KK-TNCN',
    'pitReturn.runsFrom': 'Księgi prowadzą płace według kont, nigdy według osób, więc ta deklaracja powstaje z list płac kwartału, które podajesz poniżej: jeden pracownik w wierszu, według anonimowego kodu. Pacioli odczytuje tylko kolumny wymienione poniżej, aby obliczyć deklarację, i niczego nie zachowuje. Imię i nazwisko ani żadna inna kolumna nie opuszczają tej strony.',
    'pitReturn.region': 'Region płacy minimalnej',
    'pitReturn.regionChoose': 'Wybierz region',
    'pitReturn.regionN': 'Region {region}',
    'pitReturn.regionHelp': 'Region firmy (vùng): ogranicza ubezpieczenie na wypadek bezrobocia, a więc dochód do opodatkowania.',
    'pitReturn.runs': 'Listy płac kwartału',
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
    'pitReturn.problem.empty': 'Wklej listy płac kwartału: wiersz nagłówka, potem jeden pracownik w wierszu.',
    'pitReturn.problem.columns': 'w nagłówku brak: {columns}.',
    'pitReturn.problem.month': '„{month}” nie jest miesiącem kwartału {quarter}: wpisz miesiąc jako {example} albo {number}.',
    'pitReturn.problem.code': '„{code}” nie jest anonimowym kodem: litery, cyfry, „-” i „_”, bez spacji, bez ciągu 9 lub więcej cyfr (nigdy nazwisko, numer dokumentu ani konto bankowe).',
    'pitReturn.problem.amount': '{column} nie jest kwotą w pełnych đồng.',
    'pitReturn.problem.dependants': 'dependants „{value}” nie jest liczbą od 0 do 20.',
    'pitReturn.problem.resident': 'resident „{value}” nie jest yes ani no.',
    'pitReturn.problem.twice': '{code} występuje w {month} dwa razy.',
    'pitReturn.refused.beforeForm': 'Pacioli podaje tę deklarację od 2026-Q3, według okólnika 89/2026. Wcześniejsze kwartały używają wcześniejszych wzorów, których Pacioli nie sprawdził.',
    'pitReturn.refused.quarterly': '05/KK-TNCN deklaruje kwartał, nie miesiąc (okólnik 89/2026 art. 22.1(a)).',
    'pitReturn.refused.notVietnam': 'Ta deklaracja jest dla firmy w Wietnamie prowadzącej księgi w VND.',
    'pitReturn.people.one': '{count} osoba',
    'pitReturn.people.few': '{count} osoby',
    'pitReturn.people.many': '{count} osób',
    'pitReturn.people.other': '{count} osoby',
    'pitReturn.period': 'Kwartał od {from} do {to}, w {currency}.',
    'pitReturn.line.15': 'Liczba wszystkich pracowników, którym wypłacono',
    'pitReturn.line.16': 'W tym: rezydenci z umową o pracę',
    'pitReturn.line.17': 'Liczba osób, od których pobrano podatek',
    'pitReturn.line.18': 'Rezydenci',
    'pitReturn.line.19': 'Nierezydenci',
    'pitReturn.line.20': 'Łączny dochód do opodatkowania wypłacony',
    'pitReturn.line.21': 'Rezydenci',
    'pitReturn.line.22': 'Nierezydenci',
    'pitReturn.line.29': 'Dochód do opodatkowania wypłacony osobom podlegającym poborowi',
    'pitReturn.line.30': 'Rezydenci',
    'pitReturn.line.31': 'Nierezydenci',
    'pitReturn.line.32': 'Podstawa opodatkowania',
    'pitReturn.line.33': 'Rezydenci',
    'pitReturn.line.34': 'Nierezydenci',
    'pitReturn.line.35': 'Podatek PIT do pobrania w okresie',
    'pitReturn.line.42': 'Łączny pobrany podatek PIT',
    'pitReturn.line.43': 'Rezydenci',
    'pitReturn.line.44': 'Nierezydenci',
    'pitReturn.secondaryWhy': '{lines}: wzór nie określa, kto „podlega poborowi”; tu przyjęto osoby, od których pobrano podatek. Potwierdza to wietnamski księgowy.',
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
    'pitReturn.ledgerTotals': 'Pobrane w księdze: {ledger}; zadeklarowane w [42]: {declared}.',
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
    'pitReturn.issue.LEDGER_DIFFERS': 'Księga różni się od list płac: zobacz miesiące i zapisy powyżej.',
    'citQuarters.title': 'Zaliczki CIT kwartalnie',
    'citQuarters.show': 'Pokaż kwartały',
    'citQuarters.estimate': 'Szacowany CIT za rok',
    'citQuarters.estimateHelp': 'W pełnych đồng. Księgi go nie znają: kwartały są z nim porównywane.',
    'citQuarters.finalised': 'CIT za rok według rozliczenia',
    'citQuarters.finalisedHelp': 'Po złożeniu 03/TNDN: 80% liczy się wtedy od tej kwoty. Do tego czasu zostaw puste.',
    'citQuarters.priorYearField': 'Podatek z wcześniejszego roku zaksięgowany w Q1',
    'citQuarters.priorYearHelp': 'Niedopłata z rozliczenia wcześniejszego roku, ujęta na 3334 w Q1: to nie jest zaliczka za ten rok. Zostaw puste, jeśli jej nie ma.',
    'citQuarters.problem.year': 'Wybierz rok od 2026.',
    'citQuarters.problem.estimate': 'Podaj szacowany CIT za rok.',
    'citQuarters.problem.amount': 'Kwota w pełnych đồng, 0 lub więcej.',
    'citQuarters.problem.priorAboveQ1': 'Więcej niż ujęto na 3334 w Q1: podatek z wcześniejszego roku jest częścią kwoty Q1.',
    'citQuarters.refused.notVietnam': 'To jest dla firmy w Wietnamie prowadzącej księgi w VND.',
    'citQuarters.heading': 'Zaliczki na podatek dochodowy od osób prawnych, {year}',
    'citQuarters.what': 'Ile każdy kwartał ujął na 3334 i ile za niego zapłacono, w {currency}. Nie ma deklaracji kwartalnej: podatek płaci się kwartalnie i rozlicza za rok.',
    'citQuarters.deadline': 'Kwartalny termin płatności nie jest potwierdzony: nie przeczytano tekstu źródłowego, więc nie podano daty i nie mówi się, że coś zapłacono w terminie. Potwierdza go księgowy.',
    'citQuarters.col.quarter': 'Kwartał',
    'citQuarters.col.setAside': 'Ujęte',
    'citQuarters.col.paid': 'Zapłacone',
    'citQuarters.col.unpaid': 'Jeszcze niezapłacone',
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
    'citQuarters.shareWhy': 'Zaliczki z czterech kwartałów muszą sięgnąć 80% podatku z rozliczenia rocznego, z odsetkami od niedopłaty (dekret 252/2026 art. 24.3, czytany w streszczeniach: źródło wtórne). Przed rozliczeniem liczy się od szacunku.',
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
    'citQuarters.settles.notThisYear': 'nie za ten rok',
    'citQuarters.finalisation': 'Rozliczenie roczne, 03/TNDN, nie jest tu jeszcze sporządzane.',
    'citQuarters.issue.shortEstimate': 'Zaliczki, {paid}, są poniżej 80% szacowanego podatku ({required}): brakuje {shortfall}. Reguła dotyczy podatku z rozliczenia (źródło wtórne).',
    'citQuarters.issue.shortFinalised': 'Zaliczki, {paid}, są poniżej 80% podatku z rozliczenia ({required}): brakuje {shortfall}, z odsetkami za zwłokę (źródło wtórne).',
    'citQuarters.issue.needsDeadline': '80% ({required}) osiąga się tylko dzięki {after} zapłaconym po 31 grudnia. Liczą się tylko, jeśli zapłacono je w terminie czwartego kwartału, który nie jest potwierdzony: potwierdza go księgowy.',
    'citQuarters.issue.CIT_Q1_MAY_INCLUDE_PRIOR_YEAR': 'Kwota Q1 może zawierać podatek z wcześniejszego roku: jeśli tak, podaj go powyżej, aby pominąć go w 80%.',
    'citQuarters.issue.LEDGER_DIFFERS': 'Część zapisów na 3334 to ani ujęty podatek, ani zapłata: kwartały je pomijają.',
    'vat.title': 'Rejestry faktur VAT',
    'vat.kind.sales': 'Sprzedaż (bán ra)',
    'vat.kind.purchase': 'Zakupy (mua vào)',
    'vat.accounts': 'VAT odczytany z {accounts}',
    'vat.col.rate': 'Stawka',
    'vat.col.invoices': 'Faktury',
    'vat.col.net': 'Netto',
    'vat.col.vat': 'VAT',
    'vat.col.invoice': 'Faktura',
    'vat.col.number': 'Seria / numer',
    'vat.col.taxId': 'NIP',
    'vat.return': 'faktura korygująca',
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
    'credentials.owner.change': 'Zmień nazwisko',
    'credentials.owner.set': 'Ustaw nazwisko',
    'credentials.owner.name': 'Imię i nazwisko',
    'credentials.owner.save': 'Zapisz nazwisko',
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
    'home.monthEnd': 'Zamknięcie miesiąca',
    'docPage.fromQuote': 'Utworzona z oferty',
    'settings.log.more': 'Pokaż starsze',
    'close.title': 'Zamknięcie miesiąca',
    'close.intro':
      'Sprawdź, co jest jeszcze otwarte w okresie, a potem zamknij księgi do jego ostatniego dnia. Niczego z datą do dnia zamknięcia włącznie nie można zaksięgować ani anulować, dopóki zatwierdzający nie otworzy okresu ponownie.',
    'close.lockedTo': 'Księgi są zamknięte do {date} włącznie.',
    'close.notLocked': 'Księgi nie są jeszcze zamknięte za żaden okres.',
    'close.lastChange': 'Ostatnia zmiana: {who}, {at}: {reason}',
    'close.check.title': 'Przed zamknięciem: co jest jeszcze otwarte',
    'close.ready':
      'Gotowe do zamknięcia {from} – {to}: nic nie jest otwarte, a zestawienie obrotów i sald się bilansuje.',
    'close.notReady':
      'Okres {from} – {to} nie jest gotowy do zamknięcia. Otwarte: {count}.',
    'close.item.drafts': 'Niezaksięgowane szkice: {count}',
    'close.item.drafts.ok': 'Brak niezaksięgowanych szkiców.',
    'close.item.approvals': 'Otwarte zatwierdzenia: {count}',
    'close.item.approvals.ok': 'Brak otwartych zatwierdzeń.',
    'close.item.bank': 'Nieuzgodnione pozycje wyciągu bankowego: {count}',
    'close.item.bank.ok': 'Wszystkie pozycje wyciągu bankowego są uzgodnione.',
    'close.item.trialBalance': 'Zestawienie obrotów i sald się nie bilansuje.',
    'close.item.trialBalance.ok': 'Zestawienie obrotów i sald się bilansuje.',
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
    'close.openTb': 'Otwórz zestawienie obrotów i sald',
    'close.yearEnd':
      '{date} to ostatni dzień roku obrotowego. Zaksięgowane zapisy zamykające: {posted}. Zapisy zamykające w szkicu: {drafts}.',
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
    'quotes.back': '← Wszystkie oferty',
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
    'forms.choose': 'Formularz',
    'forms.notApplies': 'nie dla tej firmy',
    'forms.asOf': 'Na dzień',
    'forms.preview':
      'Wersja wstępna, wymaga lokalnej weryfikacji: przed złożeniem sprawdź każdą kwotę z jej źródłem.',
    'forms.col.line': 'Pozycja',
    'forms.col.code': 'Kod',
    'forms.col.note': 'Nota',
    'forms.col.trace': 'Skąd pochodzi',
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
    'tax.intro':
      'Szablony podatków podawane w pozycjach faktur: konto i stawka każdego wiersza, gdzie szablon jest używany, i jego zmiany. Tutaj tylko do odczytu.',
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
    'unit.lineStock': '{quantity} po {rate} w jednostce magazynowej',
    'forms.tie.title':
      'Ten formularz się nie zgadza: sprawdź kwoty przed złożeniem.',
    'forms.tie.line':
      '{column}: pozycja {left} wynosi {leftAmount}, a pozycja {right} {rightAmount}, różnica {difference}.',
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
      'Nonprofit (net assets): dla stowarzyszenia lub organizacji charytatywnej. Aktywa netto zamiast kapitału własnego oraz Sprawozdanie z działalności i Sprawozdanie z sytuacji finansowej. Planu kont nie można później zmienić.',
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
    'nav.assets': 'Środki trwałe',
    'nav.schedules': 'Rozliczenia międzyokresowe',
    'tie.account': 'Konto',
    'tie.ledger': 'Księga główna',
    'tie.difference': 'Różnica',
    'assets.title': 'Ewidencja środków trwałych',
    'assets.intro':
      'Środki trwałe na dzień: wartość początkowa, umorzenie, wartość netto i uzgodnienie z księgą główną.',
    'assets.asOf': 'Na dzień',
    'assets.none': 'Brak środków trwałych w ewidencji na dzień {date}.',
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
    'loyalty.expires': 'Wygasa',
    'loyalty.invoiceTotal': 'Wartość faktury',
    'loyalty.state.active': 'Do wymiany',
    'loyalty.state.expired': 'Wygasłe',
    'loyalty.state.redeemed': 'Wymienione',
    'loyalty.state.later': 'Po tej dacie',
    'loyalty.pointsLink': 'Punkty lojalnościowe',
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
    'stock.ledger.intro':
      'Wszystkie zapisy magazynowe w kolejności wyceny: przyjęcie lub wydanie, zmiana wartości i stan po nim.',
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
    'stock.tie.accounts': 'Konta zapasów',
    'stock.col.location': 'Miejsce',
    'stock.col.value': 'Wartość',
    'stock.col.date': 'Data',
    'stock.col.valueChange': 'Zmiana wartości',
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
    'till.section.loyaltyValue': '{points} pkt · {amount}',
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
    'till.sessions.status': 'Stan',
    'till.sessions.all': 'Wszystkie',
    'till.sessions.none': 'Brak zmian kasowych.',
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
    'till.session.closedBy': 'Policzył i zamknął: {name}, {at}.',
    'till.session.cashAccount': 'Konto gotówki: {account}.',
    'till.session.superseded':
      'Pakiet {batch} zastąpiono nowszym wnioskiem i nie można go już rozstrzygnąć. Do rozstrzygnięcia:',
    'till.session.asked': 'Ponownie poproszono o zatwierdzenie:',
    'till.session.requestAgain': 'Poproś ponownie o zatwierdzenie',
    'till.session.againHelp':
      'Pakiet tej zmiany nie może zostać zaksięgowany w obecnej postaci (zmienił się, został odrzucony albo zatwierdzony wcześniejszym kluczem zatwierdzającego). Poproś ponownie: nowy pakiet bierze szkice zmiany w obecnej postaci, a stary zostaje odłożony.',
    // #21 r33: the till routes (master b4224dc3).
    // r44: the core's default payment methods and unit, in words.
    'till.method.Cash': 'Gotówka',
    'till.method.Bank': 'Bank',
    'till.method.Transfer': 'Przelew',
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
    'till.close.nothing':
      'W tej zmianie nic nie sprzedano: zamknięcie nie wymaga zatwierdzenia i niczego nie księguje.',
    'till.close.nothingCounted': 'Policzono: {amount}.',
    'till.close.sendEmpty': 'Zamknij zmianę',
    'till.close.confirmBodyEmpty':
      'Zmiana kończy się teraz: sprzedaż po tym trafi do następnej zmiany. Nic nie sprzedano, a gotówka się zgadza, więc nie ma czego zatwierdzać ani księgować; liczenie zostaje zapisane.',
    'till.close.closedEmpty':
      'Zmiana {session} jest zamknięta. Nic nie sprzedano, a policzona gotówka ({amount}) się zgadza, więc nie ma czego zatwierdzać ani księgować.',
    'till.close.toSession': 'Zmiana',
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
    'till.refusal.COUNT_RECORDED':
      'Ta zmiana została już policzona, z innym wynikiem. Zapisane liczenie obowiązuje: poproś ponownie z nim.',
    'till.refusal.DIFFERENCE_CHANGED':
      'Różnica zmieniła się od sprawdzenia (w międzyczasie zapisano sprzedaż lub zwrot). Sprawdź liczenie ponownie i zamknij.',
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
      'Każdy budżet w zestawieniu z księgami, według kont i miesięcy. Budżety ustala agent (set_budget); ta strona je pokazuje i niczego nie zmienia.',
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
    'budgets.cumulative': 'Narastająco',
    'budgets.help':
      'Wykonanie to obroty w księdze w danym miesiącu, w kierunku samego konta (koszty i aktywa: Wn − Ma; przychody, zobowiązania i kapitał: Ma − Wn). Odchylenie = wykonanie − budżet: powyżej zera to przekroczenie budżetu, poniżej zera wykonanie poniżej budżetu. Grupa to suma jej kont. Zapisy zamknięcia roku są pominięte w przychodach i kosztach, jak w rachunku zysków i strat.',
    'budgets.balanceSheetNote':
      'Dla kont bilansowych (aktywa, zobowiązania, kapitał) wykonanie to obroty netto w okresie, nie saldo.',
    'budgets.subtree': 'Tylko {account} i konta pod nim.',
    'budgets.allAccounts': 'Pokaż wszystkie konta',
    'budgets.noRows':
      'Na tych kontach w tych miesiącach nie ma budżetu ani zapisów.',
    'budgets.narrow':
      'Na wąskim ekranie każde konto pokazuje sumy za wybrane miesiące. Wybierz najwyżej trzy miesiące, aby zobaczyć je miesiąc po miesiącu.',
    'budgets.account': 'Konto',
    'budgets.monthsEach': '{figure} według miesięcy',
    'budgets.monthsRunning': '{figure} narastająco według miesięcy',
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
    'budgets.over': 'ponad budżet o {amount}',
    'budgets.under': 'poniżej budżetu o {amount}',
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
      'Nic z tego, co zatwierdzono, się nie zmieniło, więc zatwierdzenie nadal obowiązuje. Poproś agenta o ponowne włączenie konta (set_account_disabled), a potem zaksięguj. Albo poproś go o odrzucenie wersji roboczej: zatwierdzenie wtedy wygasa.',
    'disabled.whatBatch':
      'Nic z tego, co zatwierdzono, się nie zmieniło, więc zatwierdzenie partii nadal obowiązuje. Poproś agenta o ponowne włączenie konta (set_account_disabled), a potem zaksięguj. Albo poproś go o odrzucenie wersji roboczej: wygasa wtedy cała partia, a jej pozostałe dokumenty wymagają nowego wniosku.',
    'disabled.whatPending':
      'Zatwierdzenie jest odrzucane, dopóki konto jest wyłączone. Poproś agenta o ponowne włączenie konta (set_account_disabled) albo o zmianę wersji roboczej.',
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
    'forms.statement.gstr3b': 'GSTR-3B',
    // #47: sales and purchase orders.
    'nav.orders': 'Zamówienia',
    'docType.SalesOrder': 'Zamówienie sprzedaży',
    'docType.PurchaseOrder': 'Zamówienie zakupu',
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
    'orders.back': '← Zamówienia',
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
    'draft.issue.itemTwice':
      'Ta pozycja jest już w wierszu {n}, z tym samym centrum kosztów i projektem: połącz wiersze albo nadaj temu wierszowi inne centrum kosztów lub projekt.',
    'dims.refused.group':
      'To centrum kosztów jest grupą: wybierz jedno z centrów pod nią.',
    'dims.refused.disabled': 'To centrum kosztów jest wyłączone.',
    'dims.refused.projectClosed': 'Ten projekt jest zamknięty.',
    'dims.refused.projectDisabled': 'Ten projekt jest wyłączony.',
    'dims.refused.balanceSheet':
      'Centrum kosztów lub projekt można podać tylko w wierszu przychodu lub kosztu; konto tego wiersza nie jest żadnym z nich.',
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
    'cashiers.title': 'Kasjerzy',
    'cashiers.intro':
      'Każdy kasjer loguje się do kasy własnym loginem. Otwiera on tylko kasę: bez zatwierdzeń, bez ksiąg. Możesz go w każdej chwili cofnąć.',
    'cashiers.list': 'Kasjerzy tej firmy',
    'cashiers.none':
      'Nie ma jeszcze kasjerów. Dopóki go nie dodasz, kasa otwiera się tylko z twoim loginem.',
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
    'nav.group.books': 'Księgi',
    'nav.group.manage': 'Zarządzanie',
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
    'inbox.shown': 'Pokazano {shown} z {total}',
    'inbox.showMore': 'Pokaż więcej',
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
    'settings.zone.state': 'Teraz: {zone}',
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
    'restrictions.status.open': 'Otwarte (coś zostało)',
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
    'restrictions.refusal.RESTRICTION_DISABLED':
      '„{restriction}” jest wycofane.',
    'restrictions.refusal.RESTRICTION_NOT_FOUND':
      '„{restriction}” nie istnieje.',
    'restrictions.refusal.PACK_REQUIRED':
      'Ograniczenia darczyńców są dla firmy na amerykańskim planie kont US nonprofit.',
    'draft.col.donorRestriction': 'Ograniczenie darczyńcy',
    'draft.restrictionNone': 'Bez ograniczeń darczyńców',
  },
});
