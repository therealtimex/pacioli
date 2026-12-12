#!/bin/sh
# Runs the specs given (files or patterns), or every spec, under tape.
#
# Named specs run transpile-only (scripts/runner.sh): no type errors. So
# the local check before a handoff is the touched specs plus
# `npx tsc -p tsconfig.typecheck.json` (and `yarn ui:typecheck` and
# `yarn gallery:typecheck` for ui code), each exit code quoted in the DONE
# (shared-rules, from core r103). The full run (no arguments) type-checks
# first, then runs the suite in shards (scripts/testShards.js; --shards N).
#
# #55 (lead tools-task r34):
# - POSIX sh, by the shebang: the result doesn't depend on the caller's shell.
# - The default pattern is quoted, so tape expands it with its own glob
#   (`**` across folders). Unquoted, a shell expands `**` as `*` (one folder
#   level) and would run only what that happens to match.
# - The run prints how many spec files it found, and the default run fails
#   below MIN_SPEC_FILES, so a pattern that silently matches fewer files
#   (a moved folder, a shell expanding it) can't pass as a green run.

# The spec files when this was set (190 at 0d6eef23; 221 on 01e69a9a's
# specs, #31's testUs1099, testLedgerPermitCompanies, #60's
# testLoyaltyExpiry, testOrderServiceLines and testCompanyRegistry among
# them, with testNamesNotNfc, books:non-nfc; 226 with master e171843e's
# specs, testDuplicateBarcodes and testApproverCompanyTokens among them,
# and #46's testPostingTools; 227 with #46's testCompaniesIsolation;
# 231 on b8e81d77's specs, #63's among them, with testOutflowsAtRequest;
# 234 on f412adb3's specs (#61's testOrderForeign among them), with
# testOrderFxTools and testRunnerFloor; 236 on b0625248's specs
# (testInvoiceReturnStock), with testNoteReturnTools; 245 on fa1df2ec's
# specs (#53's testPoSignoff and testPoSignoffSchemas among them), with
# testPoSignoffTools); 250 on 35e1eecc's 247 specs (#42 P2's among them), with
# #42 P4's testDimensionPreview, testDimensionTools and testDimensionLines;
# 251 with #42 P3's testDimensionReports, on eaab5dd0; 254 on 0edaf1fb's
# specs, #65's testTillCashierSchema and testCashiers among them; 255 on
# aafa7cd4's, with #42 P4 step 4's testDimensionFilters; 256 with #65 P2's
# testTillCashierRules; 257 on 0e66e032's specs, #42's testSameItemTwoCentres
# among them; 258 with #42's testTwoCentreLines, lead r122; 259 with #66's
# testTillReturnsByLine; 262 on 523622ee's 261, #67's testTillReturnDiscard
# and #46's testHealthBootWindow among them, with #70's
# testApprovalOverview; 264 on 48a93e2e's 263 (#72's testStatementDrillDown
# came in without a raise), with #69's testInvoiceSettlements; 266 on
# 38b6ba62's 265, with #77's testStatementKeyWalk, lead r141); 267 with
# #68's testAgentRefusals (6ca5e3b4's #28 testCashFlowForeign came in
# without a raise); 268 with #77's testGallery (G1c, ui r116); 269 with
# #82's testLoyaltyUsage; 270 with #80's testTillWait; 271 with #83's
# testWorkspaceBinding (tools r101); 272 with #78's testCashFlowRealised;
# 273 with #84's testCompanyTimeZone (core r90); 276 with #86's
# testLoyaltyDriftWords (core2 r102; master had 275 under a floor of 274);
# 277 with r103's testLoyaltySubCent (core2 r103); 278 on master with
# testApprovalLoyaltyFresh turned on (d169ae61); 279 with #84's
# testTillCompanyDay (core2 r105).
# 280 with #71's testNavSections (task 71); 281 with #75's
# testOrderQuoteStatus (task 75); 282 with #87's testApproverKeyLog
# (agent r170); with task 70's testInbox, #85's testCashFlowBooksStart
# (core2 r111) and ui testCashFlowBroughtIn (core2 r112), and #93's spec,
# 286 (lead's merge, 2026-12-08); 289 with #84 r136's, #91's and #96's
# specs (lead's merge, 2026-12-08); 291 with #92's (task 92); 292 with
# #76's testOwnerPages76 (task 76); 294 with #89's testUsNonprofit and
# testNonprofitWords (task 89); 295 with #70's testApprovalReview (task
# 70b); 297 with #90's testDonorRestrictions and testRestrictionApprovals
# (core2 r115/r116); 298 with #90's pages spec (task 90ui); 299 with
# #94's testForm990 (tools r127); 300 with #95's named-approver spec
# (core r93); 301 with #95's testCredentials (ui r138); 303 with #90's
# testRestrictedCashFlow and #89's testStatementAccountOrder (core2 r117).
# 304 with #94's view-routes spec (tools r129); 305 with #97's
# testTillSelling97 (task 97); 306 with #95's testCredentialsFollowups
# (ui r139); 307 with testTrialBalanceRootOrder (core2 r119); 310 with
# #109's and #114's specs (agent r181, tools r131); 311 with
# testUiFollowupsR140 (ui r140); 312 with #107/#98's testOrganizationType
# (core r95); 313 with #109 part 2's testPitCitReturns (agent r182);
# 314 with testVnYearEndForms (#108, core2 r120); 315 with
# testVatReturnPage (ui r141); 316 with #114's testEInvoiceBlock (core r96);
# 318 with testEInvoiceApprovals and testEInvoiceGolden (agent r183); 319
# with #114 round 3's spec (tools r132); 320 with ui r142's spec; 321 with
# testVnNotesForms (#108 part 2, core2 r121); 322 with testUsPayrollRound1
# (#103 round 1, core r97); 323 with #109 part 3's testCitReturn (agent
# r184); 324 with testUiR143 (ui r143); 325 with testVnAccountingBooks (#108
# part 3, core2 r122); 326 with #103 F's testUsPayrollImport (agent r185); 327
# with testPitFinalisationFct (task 109q); 328 with the e-invoices page's
# spec (task 114p); 329 with the TT99 pack's spec (tools r137); 330 with
# testUsPayrollRound2 (#103 round 2, core r98); 331 with #114 6a-tools'
# spec (tools r138); 333 with #99's testScheduleC and its page's
# testScheduleCPage (task 99); 334 with testTt200Opening (#110-4, agent
# r186); 335 with testVnTT99Forms (#110 part 2, core2 r123); 336 with
# testEInvoiceAdjustingCore (#114 6a-core, core r99); 337 with testUiR144
# (ui r144); 338 with testFormOpeningColumn (core2 r124); 339 with
# testVnYearStart (#110 year start, core r100); 340 with testUiTask108b
# (task 108b, the Accounting books page); 341 with testUiR146 (ui r146);
# 343 with testUsPayrollTaxes and testPayrollTaxesPage (task 103p); 344
# with testTt99TaxPreviews (#110, agent r187); 345 with testMicroPack116
# (#116 round 116-1, tools r142); 347 with testHousehold112 and
# testHouseholdPage (#112, task 112); 348 with testEInvoiceAdjustingAgent
# (#114 6a-agent, agent r188); 350 with testHousehold112b and
# testHousehold112bPage (#112, task 112b); 351 with testMicroBooks116
# (#116 round 116-2, core2 r126); 352 with testUiR148a (#112, ui r148a);
# 354 with testPdfText144 and testTools144Ui (#116 #108, tools r144);
# 355 with testVatReturnLoyalty (#109, agent r190); 356 with
# testFormsByTypeInForce (#112 #116, agent r191); 357 with
# testTt58PeriodGate145 (#116, tools r145); 358 with testUiR147 (#108
# #103, ui r147); 359 with testMicroStatements116 (#116 round 116-4, core2);
# 360 with testMicroAgent116 (#116 round 116-5, agent r193); 361 with
# testShards (brief 10, core r103).
# 362 with testUiR148 (#110, ui r148); 363 with testLeakPairs (core r102b,
# verifier r66); 364 with testUiR149 (#116, ui r149); 365 with testBooks131
# (#112 #110, core2 r131); 366 with testBooks131bPage (#112 #110, core2
# r131b); 367 with testUsPayrollYear (#103, core r104); 368 with
# testUiR150 (#103, ui r150); 369 with testUiR151 (#116 #103, ui r151);
# 370 with testCheckInvariants (#108, core2 r133); 371 with testUiR152
# (#116, ui r152); 372 with testAlreadyDecided70 (#70, agent r197); 374
# with testInterimForms135 and testInterimForms135Page (#110, core2 r135);
# 375 with testCardClearing74 (#74, agent r200); 376 with testUiR153 (#70
# #116, ui r153); 377 with models/cardClearing/tests/testCardClearing74
# (#74, tools r151); 378 with testCardClearingSwitch74 (#74, agent
# r201b); 379 with testCondensedForms136 (#110, core2 r136); 380 with
# testFirstYear137 (#110, core2 r137); 381 with testSCorp101 (#101, tools
# r152); 382 with testTestDbSync (brief 10 H4′, core r107); 383 with
# testUiR155b (#101, ui r155b); 384 with testForm1120102 (#102, core2
# r138); 385 with testSCorpDistributionParty101 (#101, core r109); 386
# with server/tests/testCardClearingRoutes74 (#74, agent r203c); 387 with
# testForm1120S101 (#101 part 2, tools r153); 388 with
# testShareholderDistribution101 (#101 part 3, agent r203b); 389 with
# testUiR156 (#101 part 4a, ui r156); 390 with testUiR157 (#74 U1, ui
# r157); 391 with testEInvoiceSettings114 (#114, agent r205); 392 with
# testVnYearStartTypes111 (#110, core r111); 393 with
# testEInvoiceConformance (#114, tools r155); 394 with
# server/tests/testSetupOneTransaction112 (core r112); 395 with
# testDistributionK1Agree206 (#101, agent r206); 396 with testUiR156b
# (#101, ui r156b); 397 with testUiR158 (issue 114, ui r158/r158a); 398
# with testEInvoiceYearSymbol113 (#114, core r113; core-verify r75 S4-1)
# as well (ui r158b, e-invoice batch 2); 399 with testPartners100 (#100
# P1, core r115); 400 with testSCorpSequence141 (#101, tools r159); 401
# with testEInvoiceNoSymbol207 (#114, agent r207b); 402 with
# testPartnershipClose100 (#100 P2, core2 r144); 403 with testForm1120Page
# (#102, ui r159); 404 with testEInvoicePreview116 (#114, core r116); 405
# with testPartnerDrafts100 (#100 P4, agent r208); 406 with
# testForm1065100 (#100 P3, tools r163); 407 with testForm1120SPage
# (#101, ui r161); 408 with testPartnersYearClosed117 (#100, core
# r117); 409 with testEInvoiceSignedSeries169 (#114, tools r169); 410
# with testUiR162 (#100 P5, ui r162); 411 with testFiscalYear163
# (first year up to 15 months P1, core2 r163); 412 with
# testFirstYearClose164 (first year P2, core2 r164); 413 with
# testFirstYearStatements165 (first year P3, core2 r165); 414 with
# testCloseStale124 (milestone v0.4.14 S4, core r124); 415 with
# testVnCloseStale166 (#117, core2 r166); 416 with
# testApprovalCloseStale125 (#118, core r125); 417 with
# testCloseRedraft213 (#118, the promise kept, agent r213); 418 with
# testVnCloseApprovals167 (#117/#118, core2 r167); 419 with
# testLoyaltyCancel214 (core2 r168 sweep, #82 S4 2, agent r214); 420 with
# testVnCloseUnit170 (#117/#118, a VN close as one unit, core2 r170); 423 with
# testRestrictedClose169, testRestrictionForm169 and testReleaseCard169 (#90, core2 r169); 424 with
# testVnCloseApproved170b (#117/#118, an approved entry of a VN close, core2 r170b); 425 with
# testRestrictionOpen169c (#90, Open means not fully released, core2 r169c); 426 with
# testVnYearStartMissing170c (#117/#118, a missing earlier year start, core2 r170c); 427 with
# testRestrictedInvoice169b (#90, restricted sales-invoice lines, core2 r169b); 428 with
# testInvoiceRestriction219 (#90, a sales line's restriction by tool, agent r219); 429 with
# testCreditNoteSplit220 (#90, a credit note's restricted part by amount, agent r220); 430 with
# testRefusalCodes222 (codes for the sales-invoice line refusals, agent r222); 431 with
# testVnNotVnd175 (#111 P0, returns refuse books not in VND, core2 r175); 432 with
# testFoundation105 (#105-1, the private-foundation type, tools r181); 433 with
# testVnTranslate176 (#111 P1, B01/B02-DN in VND from USD books, core2 r176b); 434 with
# testExcise105 (#105-4, a private foundation's excise tax, tools r183); 435 with
# testUsHoa104 (#104 P0, the HOA type and chart, core r132); 436 with
# testHoaFunds104 (#104 P1a, funds, core r133); 437 with
# testUiR181 (#105, the private foundation on Settings, ui r181); 438 with
# testHoaUnits104 (#104 P3a, units and unit owners, core r134); 439 with
# testHoaReserve178 (#104 P2, the reserve's components and fund transfers, core2 r178); 440 with
# testValues105 (#105-3a, a private foundation's month-end investment values, tools r186); 441 with
# testImportCycle137 (the tool layer's helpers → approvals → printModel import cycle, core r137); 442 with
# testUiR183 (a Vietnamese invoice's tax list offers only its side's VAT templates, ui r183); 443 with
# testUiR184 (#104 P6, the reserve's Component and the fund-transfer card, ui r184); 444 with
# testRelatedParties111 (#111 P2, Vietnamese related parties, core2 r181); 445 with
# testForm1120H104 (#104 P5, the Form 1120-H tests and preview, tools r187); 446 with
# testForm1120HCounts104 (#104 P5b, the owner's Form 1120-H choices, tools r188); 447
# with testCooperative113 (#113 C1, a Vietnamese cooperative, core r139); 448 with
# testSingaporeSetup120 (#120 SG1, Singapore's financial year and date format); 449 with
# testSgStatements120 (#120 SG2, Singapore's chart in the cash flow and equity); 451 with
# testSgIdentifiers120 and testSgIdentifiersUi120 (#120 SG5, Singapore's UEN and GST registration number); 452
# with testDistribution105 (#105 105-5, a private foundation's minimum distribution, tools r189);
# 453 with testForm990pfSummary105 (#105 105-6, the Form 990-PF summary, tools r190).
# 454 with testGrant105 (#105 105-2a, the Grant record, core r143); 456 with
# testUiR186 (ui r186, #104 P6's pages) and testUiR187 (ui r187, vatWrongSide); 457 with
# testUiR189 (ui r189, #104 the pages' follow-up); 459 with testAssessmentSplit and
# testAssessmentPlan (#104 P3b, the assessment split and the drafting plan); 460 with
# testHoaAssessments104 (#104 P3b, the assessment schedule's tools).
# Raise it when specs are added; lower it only with the change that
# removes specs.
MIN_SPEC_FILES=460

# verifier-2 r84 note 1 (lead r98): the floor guards its own form. A value
# that isn't a plain number (a pasted colour code, as master had from
# 397c3b43 until f412adb3) made the compare below error and the floor
# silently off; now it stops every run. tests/testRunnerFloor pins it.
case "$MIN_SPEC_FILES" in
  '' | *[!0-9]*)
    echo "scripts/test.sh: MIN_SPEC_FILES isn't a number: $MIN_SPEC_FILES" >&2
    exit 1
    ;;
esac

# core r103 (brief 10, H1): `--shards N` (or PACIOLI_TEST_SHARDS) runs the
# files in N tape processes in parallel (scripts/testShards.js). It is taken
# out of the arguments here; the rest are the files or patterns, as before.
asked="${PACIOLI_TEST_SHARDS:-}"
n=$#
while [ "$n" -gt 0 ]; do
  a=$1
  shift
  n=$((n - 1))
  case "$a" in
    --shards)
      asked=${1:-}
      [ "$n" -gt 0 ] && { shift; n=$((n - 1)); }
      ;;
    --shards=*) asked=${a#--shards=} ;;
    *) set -- "$@" "$a" ;;
  esac
done
case "$asked" in
  '') ;;
  *[!0-9]* | 0)
    echo "scripts/test.sh: --shards must be a whole number of 1 or more, not \"$asked\"" >&2
    exit 1
    ;;
esac

if [ $# -eq 0 ]; then
  set -- './**/tests/**/*.spec.ts'
  default=1
else
  default=0
fi

# The files tape will load: each pattern by tape's own glob (its own copy,
# so the count can't drift from what tape loads; verifier-2 r37 note 2),
# each plain argument as itself. A plain argument that doesn't exist is
# refused here, so a sharded run can't drop it and go green (verifier-2
# r103 S2-1; tape itself fails on it in one process).
count=$(node -e '
  const fs = require("fs");
  // As tape itself resolves it, from its own folder.
  const glob = require("module").createRequire(require.resolve("tape"))("glob");
  let n = 0;
  const missing = [];
  for (const a of process.argv.slice(1))
    if (glob.hasMagic(a)) n += glob.sync(a).length;
    else if (fs.existsSync(a)) n += 1;
    else missing.push(a);
  if (missing.length) {
    process.stderr.write("scripts/test.sh: no such spec file: " + missing.join(", ") + "\n");
    process.exit(1);
  }
  process.stdout.write(String(n));
' "$@") || exit 1
echo "scripts/test.sh: $count spec file(s)"
if [ "$count" -eq 0 ]; then
  echo "scripts/test.sh: no spec file matches: $*" >&2
  exit 1
fi
if [ "$default" -eq 1 ] && [ "$count" -lt "$MIN_SPEC_FILES" ]; then
  echo "scripts/test.sh: $count spec files, fewer than the $MIN_SPEC_FILES expected" >&2
  exit 1
fi

export IS_TEST=true

# core r103 (brief 10, H2): the tests run transpile-only (scripts/runner.sh),
# so the full run type-checks once first: the server, agent-tools, the
# tests and ui/tests (tsconfig.typecheck.json). A type error fails the run
# here, once. PACIOLI_TEST_TYPECHECK=0 skips it where a job of its own has
# done it (CI's typecheck job).
if [ "$default" -eq 1 ] && [ "${PACIOLI_TEST_TYPECHECK:-1}" != 0 ]; then
  echo "scripts/test.sh: type-checking (tsc -p tsconfig.typecheck.json)"
  node ./node_modules/typescript/bin/tsc -p tsconfig.typecheck.json || {
    echo "scripts/test.sh: the type-check failed: no test was run" >&2
    exit 1
  }
fi

# The shards: as asked; else, for the full run, scripts/testShards.js picks
# (min(4, cores), fewer when memory is short). A run of named files stays
# one process, as before, unless --shards says otherwise.
if [ -n "$asked" ]; then
  shards=$asked
elif [ "$default" -eq 1 ]; then
  shards=auto
else
  shards=1
fi
if [ "$shards" != 1 ]; then
  [ "$shards" = auto ] && shards=0
  PACIOLI_TEST_SHARDS_ASKED=$shards exec node ./scripts/testShards.js "$@"
fi
# #55: each spec file runs as if alone in the tape process
# (tests/harness/isolate.ts): env, umask, cwd and the repo's class methods
# are put back around every file, and its temp folders removed.
# Pacioli (lead core2-task r10 item 5; verifier-2 r33): the run fails when
# tape (a failing test) or tap-spec fails. POSIX sh, as dash has no
# pipefail: each side of the pipe writes its exit status to fd 3, which is
# read back here; tap-spec's output goes to the real stdout (fd 4).
exec 4>&1
statuses=$(
  {
    { ./scripts/runner.sh ./node_modules/.bin/tape -r ./tests/harness/isolate.ts "$@" 3>&- 4>&-; echo $? >&3; } |
      ./node_modules/.bin/tap-spec 3>&- >&4 4>&-
    echo $? >&3
  } 3>&1
)
exec 4>&-
for status in $statuses; do
  [ "$status" -eq 0 ] || exit "$status"
done
