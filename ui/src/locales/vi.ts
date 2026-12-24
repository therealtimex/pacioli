/**
 * Tiếng Việt. One plural form (`.other` only). Dates stay YYYY-MM-DD, as
 * before this file existed.
 */
import { language } from './types';

export default language({
  code: 'vi',
  name: 'Tiếng Việt',
  locale: 'vi-VN',
  review: 'native',
  numbers: { group: '.', decimal: ',', minimumGroupingDigits: 1 },
  dates: 'iso',
  messages: {
    'field.legalRegistrationNumber': 'UEN hoặc số đăng ký',
    'field.receivedByPeppol': 'Nhận qua Peppol',
    'field.supplierDocumentUuid': 'UUID chứng từ nhà cung cấp',
    'field.supplierReference': 'Số hóa đơn của nhà cung cấp',
    'field.invoiceSeries': 'Ký hiệu hóa đơn GTGT',
    'field.invoiceNumber': 'Số hóa đơn GTGT',
    'field.documentUuid': 'UUID chứng từ',
    'invoiceNow.identityIndividual': 'Cá nhân (NA trong tệp)',
    'invoiceNow.identityMissing': 'Chưa lưu',
    'invoiceNow.yes': 'Có',
    'invoiceNow.no': 'Không',
    'field.partyGstRegistrationNumber': "Số đăng ký GST của khách hàng",
    'own.refused.srcaSNoCustomerGst':
      "Hóa đơn này có dòng mã SRCA-S (khách hàng tự kê khai GST) nhưng khách hàng chưa có số đăng ký GST. Hóa đơn thuế theo cơ chế này phải ghi số đó. Hãy ghi số đăng ký GST của khách hàng, hoặc dùng mã GST khác nếu giao dịch này không theo cơ chế khách hàng tự kê khai. Chưa có gì thay đổi.",
    'own.refused.invoiceNowPrepared':
      'Tệp InvoiceNow của hóa đơn này đã được lập. Bạn không thể hủy hóa đơn này. Hãy nhờ agent của bạn lập phiếu ghi có để điều chỉnh.',
    'settings.log.action.confirm_invoicenow_legacy_identity':
      'Đã xác nhận số đăng ký pháp lý trên hóa đơn cũ',

    'app.title': 'Pacioli',
    'app.subtitle': 'Phê duyệt',
    'app.signOut': 'Đăng xuất',
    'app.newBuild':
      'Đã có phiên bản Pacioli mới. Hãy tải lại trang để dùng (nội dung đã nhập nhưng chưa gửi trên trang này sẽ mất).',
    'app.reload': 'Tải lại',
    'app.language': 'Ngôn ngữ',
    'app.theme': 'Giao diện',
    'app.theme.system': 'Theo thiết bị',
    'app.theme.light': 'Sáng',
    'app.theme.dark': 'Tối',
    'summary.agentReasonMore': 'Mở chứng từ để đọc toàn bộ lý do của agent.',
    'app.loading': 'Đang tải…',
    'app.retry': 'Thử lại',
    'app.back': 'Tất cả yêu cầu',
    'app.error': 'Có lỗi: {message}',
    'app.unreachable':
      'Không kết nối được máy chủ Pacioli. Máy chủ có đang chạy không?',
    'app.signedInAs': 'Đăng nhập: {name}',

    'signin.title': 'Đăng nhập',
    'signin.intro':
      'Agent lập chứng từ nháp; không gì được ghi sổ cho đến khi bạn phê duyệt. Để phê duyệt hoặc từ chối, hãy đăng nhập bằng mã người duyệt. Agent không bao giờ có mã này.',
    'signin.where.file':
      'Mã người duyệt nằm trong tệp này, trên máy chạy Pacioli:',
    'signin.where.copy':
      'Để chép mã vào bộ nhớ tạm mà không hiển thị, hãy chạy lệnh này trong cửa sổ dòng lệnh trên máy đó, rồi dán vào đây:',
    'signin.where.copyButton': 'Chép lệnh',
    'signin.where.copied':
      'Đã chép lệnh. Hãy chạy lệnh trong cửa sổ dòng lệnh, rồi dán mã vào đây.',
    'signin.where.copyFailed': 'Không chép được. Hãy chọn lệnh và tự chép.',
    'signin.where.env':
      'Máy chủ này lấy mã người duyệt từ biến PACIOLI_APPROVER_TOKEN khi khởi động, không phải từ tệp. Hãy hỏi người đã khởi động máy chủ.',
    'signin.where.plugin':
      'Pacioli này được cài như một plugin của RealTimeX. Mã người duyệt chỉ hiện một lần, lúc thiết lập. Nếu bạn không có mã, hãy đặt lại mã trên trang thiết lập.',
    'signin.where.setupLink': 'Mở trang thiết lập',
    'signin.where.unknown':
      'Mã nằm trong tệp approver.token trong thư mục dữ liệu của Pacioli, trên máy chạy Pacioli.',
    'signin.os.macos': 'macOS',
    'signin.os.linux': 'Linux',
    'signin.os.windows': 'Windows (PowerShell)',
    'signin.token': 'Dán mã đăng nhập của bạn',
    'signin.name': 'Tên của bạn',
    'signin.nameHelp': 'Được ghi kèm mỗi quyết định của bạn.',
    'signin.where.line':
      'Mã người duyệt của chủ doanh nghiệp được lưu trên máy tính chạy Pacioli.',
    'signin.where.title': 'Mã ở đâu?',
    'signin.cashierLabel':
      'Thu ngân? Dán mã đăng nhập chủ doanh nghiệp đã đưa cho bạn; không cần nhập tên.',
    'signin.as': 'Đăng nhập với tên {name}',
    'signin.notYou': 'Không phải bạn?',
    'signin.submit': 'Đăng nhập',
    'signin.checking': 'Đang kiểm tra…',
    'signin.session':
      'Mã chỉ được giữ trong thẻ trình duyệt này cho đến khi bạn đăng xuất hoặc đóng thẻ.',
    'signin.needToken':
      'Hãy dán mã người duyệt hoặc mã đăng nhập của thu ngân.',
    'signin.needName': 'Hãy nhập tên của bạn.',
    'signin.wrongToken': 'Mã bị từ chối.',
    'signin.agentToken':
      'Đây là mã của agent, không thể duyệt gì. Hãy dùng mã người duyệt.',
    'signin.disabled': 'Máy chủ không nhận quyết định: {message}',
    'signin.expired': 'Mã bị từ chối; hãy đăng nhập lại.',

    'list.title': 'Yêu cầu phê duyệt',
    'list.filter': 'Trạng thái',
    'list.empty': 'Không có gì.',
    'list.emptyPending': 'Không có gì đang chờ bạn phê duyệt.',
    'list.col.status': 'Trạng thái',
    'list.refresh': 'Làm mới',
    'list.cut': 'Đang hiển thị {shown} trong số {count}.',

    'filter.approved': 'Đã duyệt',
    'filter.rejected': 'Đã từ chối',
    'filter.superseded': 'Đã thay thế',

    'action.submit': 'Ghi sổ',
    'action.cancel': 'HỦY',

    'status.pending': 'Chờ duyệt',
    'status.approved': 'Đã duyệt',
    'status.rejected': 'Đã từ chối',
    'status.superseded': 'Đã thay thế',
    'status.posted': 'Đã ghi sổ',
    'status.madeOfficial': 'Đã thành chính thức',
    'status.partly-posted': 'Đã ghi sổ một phần',
    'status.stale': 'Đã thay đổi sau yêu cầu',
    'status.outOfDate': 'Đã lỗi thời',
    'status.cantPost': 'Chưa ghi sổ được',
    // r27: lapsed (lead's discard rule, master c7f83aff).
    // r39: unused approvals; an invoice's due date.
    'status.askedAgain': 'Đã xin duyệt lại',
    'status.unused': 'Không dùng',
    'filter.unused': 'Không dùng',
    'unused.posted':
      'Không dùng: {document} đã được ghi sổ theo một phê duyệt khác.',
    'unused.postedBy':
      'Không dùng: {document} đã được ghi sổ theo phê duyệt {by}.',
    'unused.postedThenCancelled':
      'Không dùng: {document} đã được ghi sổ theo một phê duyệt khác, và sau đó đã bị hủy.',
    'unused.postedByThenCancelled':
      'Không dùng: {document} đã được ghi sổ theo phê duyệt {by}, và sau đó đã bị hủy.',
    'unused.cancelled':
      'Không dùng: {document} đã bị hủy theo một phê duyệt khác.',
    'unused.cancelledBy':
      'Không dùng: {document} đã bị hủy theo phê duyệt {by}.',
    'unused.discarded': 'Không dùng: {document} đã bị bỏ.',
    'unused.open': 'Mở {id}',
    'unused.nothing': 'Phê duyệt này không còn cho phép ghi sổ gì.',
    'field.dueDate': 'Hạn thanh toán',
    'status.lapsed': 'Mất hiệu lực',
    'lapsed.title':
      'Phê duyệt này không thể ghi sổ: bản nháp đã bị hủy sau khi lệnh ghi sổ bị từ chối.',
    'lapsed.batchKeyReplacedTitle':
      'Lô này không thể ghi sổ: một bản nháp trong lô đã bị hủy sau khi mã người duyệt dùng để duyệt lô bị thay.',
    'lapsed.batchTitle':
      'Lô này không thể ghi sổ: một bản nháp trong lô đã bị hủy sau khi lệnh ghi sổ bị từ chối.',
    'lapsed.what': '{document} đã bị hủy lúc {at}, bởi {by}.',
    'lapsed.whatAt': '{document} đã bị hủy lúc {at}.',
    'lapsed.batchWhole':
      'Cả lô mất hiệu lực: các bản nháp còn lại chỉ ghi sổ được với một lô hoặc phê duyệt mới.',
    'lapsed.next':
      'Quyết định và chữ ký vẫn giữ nguyên. Muốn ghi sổ cần một phê duyệt mới.',
    'lapsed.refusals': 'Các lần ghi sổ bị từ chối:',
    'lapsed.refusedOther': '{at}, {document}: máy chủ đã từ chối.',
    'lapsed.short':
      'Bản nháp đã hủy sau khi ghi sổ bị từ chối: không thể ghi sổ',
    // r28: refusal codes in words; accounts on groups; received, not invoiced.
    'refusal.BUSINESS_RULE_VIOLATION':
      'một quy tắc sổ sách đã từ chối khi ghi sổ',
    'refusal.VALIDATION_ERROR':
      'nội dung bị từ chối vì thiếu hoặc không hợp lệ khi ghi sổ',
    'refusal.PERIOD_LOCKED':
      'ngày chứng từ thuộc kỳ đã khóa sổ, nên không ghi sổ được',
    'refusal.POSTING_REFUSED': 'cổng ghi sổ đã từ chối ghi sổ',
    'refusal.APPROVAL_STALE':
      'quy tắc giá hoặc chiết khấu đã thay đổi sau khi duyệt, nên giá không còn đúng khi ghi sổ',
    'refusal.ACCOUNT_DISABLED':
      'chứng từ ghi vào tài khoản đã bị ngừng sử dụng sau khi duyệt, nên không ghi sổ được',
    'lapsed.refusedKnown': '{at}, {document}: {reason}.',
    'lapsed.serverWords': 'Nguyên văn của máy chủ',
    'nav.groupRefs': 'Tài khoản tổng hợp',
    'nav.rnb': 'Đã nhận, chưa có hóa đơn',
    'groupRefs.title': 'Nơi trỏ tới tài khoản tổng hợp',
    'groupRefs.intro':
      'Tài khoản tổng hợp chứa các tài khoản con, không chứa bút toán: ghi sổ vào đó sẽ bị từ chối. Các thiết lập và danh mục dưới đây đang trỏ tới một tài khoản tổng hợp, nên mỗi mục phải trỏ tới một tài khoản con của nó.',
    'groupRefs.none':
      'Không có thiết lập hay danh mục nào trỏ tới tài khoản tổng hợp.',
    'groupRefs.some.other':
      '{count} thiết lập hoặc danh mục đang trỏ tới tài khoản tổng hợp. Hãy trỏ từng mục tới một tài khoản con trước khi có chứng từ ghi sổ vào đó.',
    'groupRefs.col.where': 'Ở đâu',
    'groupRefs.col.field': 'Trường',
    'groupRefs.col.group': 'Tài khoản tổng hợp',
    'groupRefs.col.fix': 'Cách sửa',
    'groupRefs.col.document': 'Chứng từ',
    'groupRefs.fix.tool': 'Agent có thể sửa bằng',
    'groupRefs.fix.tax':
      'Agent có thể đổi dòng thuế bằng update_tax_template; mẫu thuế đã dùng cho chứng từ đã ghi sổ thì bị khóa, nên phải tạo mẫu mới bằng create_tax_template.',
    'groupRefs.fix.none':
      'Chưa có công cụ agent nào sửa được mục này: hãy tự sửa trong thiết lập công ty hoặc danh mục.',
    'groupRefs.entriesTitle': 'Bút toán đã nằm trên tài khoản tổng hợp',
    'groupRefs.entriesNone':
      'Không có bút toán nào trên tài khoản hiện là tài khoản tổng hợp.',
    'groupRefs.entriesCount.other':
      '{count} bút toán nằm trên tài khoản hiện là tài khoản tổng hợp.',
    'groupRefs.entriesHelp':
      'Không có gì thay đổi chúng: chúng được ghi sổ trước khi tài khoản trở thành tài khoản tổng hợp. Vẫn có thể hủy chứng từ để đảo bút toán.',
    'groupRefs.schema.AccountingSettings': 'Thiết lập kế toán',
    'groupRefs.schema.InventorySettings': 'Thiết lập kho',
    'groupRefs.schema.POSSettings': 'Thiết lập bán hàng tại quầy',
    'groupRefs.schema.Defaults': 'Thiết lập mặc định',
    'groupRefs.schema.Item': 'Mặt hàng',
    'groupRefs.schema.PaymentMethod': 'Phương thức thanh toán',
    'groupRefs.schema.Party': 'Đối tác',
    'groupRefs.schema.Tax': 'Mẫu thuế',
    'groupRefs.schema.LoyaltyProgram': 'Chương trình khách hàng thân thiết',
    'groupRefs.schema.FixedAsset': 'Tài sản cố định',
    'groupRefs.schema.AllocationSchedule': 'Lịch phân bổ',
    'rnb.title': 'Hàng đã nhận, chưa có hóa đơn',
    'rnb.intro':
      'Theo phiếu nhập, tại một ngày: đã nhận bao nhiêu, hóa đơn đã ghi bao nhiêu và còn mở bao nhiêu, đối chiếu với số dư tài khoản hàng đã nhận chưa có hóa đơn.',
    'rnb.ties':
      'Ngày {date}, các phiếu nhập còn mở và các bút toán không thuộc phiếu nào cộng lại bằng số dư {account}.',
    'rnb.noTie':
      'Ngày {date}, chúng không khớp với số dư {account}: chênh lệch {difference}.',
    'rnb.noTieHelp':
      'Xem các bút toán không thuộc phiếu nhập nào và chênh lệch giá bên dưới.',
    'rnb.disagree':
      'Máy chủ và phép cộng của trang này không thống nhất về việc có khớp hay không. Đừng dựa vào trang này cho đến khi được kiểm tra.',
    'rnb.openTotal': 'Còn mở trên phiếu nhập',
    'rnb.unattributedTotal': 'Không thuộc phiếu nhập nào',
    'rnb.explained': 'Cộng',
    'rnb.balance': 'Số dư {account}',
    'rnb.difference': 'Chênh lệch (cộng − số dư)',
    'rnb.receipts': 'Phiếu nhập',
    'rnb.receiptsNone': 'Không có phiếu nhập nào còn mở ngày {date}.',
    'rnb.col.receipt': 'Phiếu nhập',
    'rnb.col.party': 'Nhà cung cấp',
    'rnb.col.invoices': 'Hóa đơn',
    'rnb.col.received': 'Đã nhận',
    'rnb.col.billed': 'Đã ghi hóa đơn',
    'rnb.col.open': 'Còn mở',
    'rnb.col.document': 'Chứng từ',
    'rnb.col.amount': 'Số tiền',
    'rnb.noInvoice': 'Chưa có',
    'rnb.priceDifferences': 'Ghi hóa đơn theo giá khác:',
    'rnb.priceDifference':
      '{item}, {invoice}: {quantity} theo giá {invoiceRate}, nhận theo giá {receiptRate}; chênh lệch {difference}',
    'rnb.discountsNotCleared':
      "Chiết khấu còn nằm ở đây, từ các hóa đơn ghi sổ trước khi Pacioli trừ chiết khấu vào giá trị hàng (bản xem trước: VN-Q12 chưa được xác nhận):",
    'rnb.discountNotCleared':
      "{invoice}: {discount}. Hãy nhờ agent của bạn lập bút toán điều chỉnh; bút toán được ghi sổ sau khi được duyệt.",
    'rnb.discountNotClearedDraft':
      "{invoice}: {discount}. Bút toán điều chỉnh {draft} đang là bản nháp, chờ duyệt.",
    'rnb.discountNotClearedStale':
      "{invoice}: {discount}. Bút toán điều chỉnh {draft} không ghi sổ được: hàng đã thay đổi từ khi lập. Hãy nhờ agent của bạn hủy bản nháp và lập lại.",
    'rnb.unattributed': 'Không thuộc phiếu nhập nào',
    'rnb.unattributedNone':
      'Mọi bút toán trên tài khoản đều thuộc một phiếu nhập.',
    'rnb.receiptCount.other': '{count} phiếu nhập',
    'rnb.unattributedHelp':
      'Các bút toán trên tài khoản không thuộc phiếu nhập nào: hóa đơn ghi mà không có phiếu nhập, hoặc bút toán.',
    'rnb.toStockTie': 'Kho và sổ cái',
    // r30 (#45): a party's statement; what is overdue.
    'nav.overdue': 'Quá hạn',
    'nav.collections': 'Thu hồi nợ',
    // #91: donors and acknowledgment letters.
    'nav.donors': 'Nhà tài trợ',
    'donors.title': 'Nhà tài trợ',
    'donors.intro':
      'Khoản đóng góp theo nhà tài trợ trong một năm dương lịch, giá trị hàng hóa hoặc dịch vụ trao lại, và thư xác nhận mà nhà tài trợ ở Mỹ cần (IRS Publication 1771). Trang này không ghi sổ và không sửa chứng từ nào.',
    'donors.preview': 'Bản xem trước: cần chuyên viên thuế Mỹ xem lại',
    'donors.year': 'Năm',
    'donors.check.title': 'Kiểm tra thư',
    'donors.check.help':
      'Khoản đóng góp từ 250 trở lên cần thư xác nhận; khoản trên 75 mà nhà tài trợ nhận lại gì đó cần thêm phần công bố.',
    'donors.check.ok': 'Không có thư nào cần gửi cho năm {year}.',
    'donors.check.needsAck': 'cần thư xác nhận',
    'donors.check.needsDisclosure': 'cần công bố giá trị {value} đã trao lại',
    'donors.none':
      'Không có khoản đóng góp nào trong năm {year}. Hãy nhờ agent của bạn đánh dấu các tài khoản thu nhập nhận tài trợ là tài khoản đóng góp.',
    'donors.status.due': 'Cần gửi thư',
    // issue 220: review the exact gift settlement before making a letter.
    'donors.status.held': 'Tạm giữ thư',
    'donors.status.manual': 'Thư cũ cần sửa thủ công',
    'donors.check.manualTitle': 'Thư cần sửa thủ công',
    'donors.check.manual': 'Thư cũ {letter} ghi {prior}; khoản tặng này hiện tính {current} vì đã được xóa nợ. Hãy sửa hoặc thu hồi thư với nhà tài trợ bên ngoài Pacioli; nhờ chuyên viên thuế tổ chức phi lợi nhuận Hoa Kỳ xem lại câu chữ.',
    'donors.settlement.manualCorrection': 'Khoản tặng {gift} đã được xóa nợ toàn bộ. Thư cũ {letter} tính {prior}; số hiện tại là 0,00. Hãy sửa hoặc thu hồi thư với nhà tài trợ bên ngoài Pacioli, với sự xem xét của chuyên viên thuế tổ chức phi lợi nhuận Hoa Kỳ.',
    'donors.settlement.otherGifts': 'Thư mới có thể gồm các khoản tặng còn nhận được, nhưng việc bỏ khoản đã xóa nợ không sửa được thư cũ.',
    'donors.settlement.heldTitle': 'Thư đang tạm giữ',
    'donors.settlement.heldCheck': 'Xem xét từng khoản tất toán trước khi lập thư cho nhà tài trợ liên quan.',
    'donors.settlement.review': 'Xem xét tất toán',
    'donors.settlement.heldLetter': 'Chưa thể lập thư khi khoản tất toán của quà tặng chưa được xác định. Hãy xem xét bên dưới.',
    'donors.settlement.title': 'Xem xét khoản tất toán',
    'donors.settlement.status.unknown': 'Chưa xác định — không tính trong thư',
    'donors.settlement.status.processor_fee': 'Phí xử lý — tính số tiền gốc nhà tài trợ đã trả',
    'donors.settlement.status.forgiven': 'Đã xóa nợ — không tính trong thư',
    'donors.settlement.gift': 'Quà tặng',
    'donors.settlement.source': 'Khoản tất toán',
    'donors.settlement.amount': 'Số tiền cho quà tặng này',
    'donors.settlement.evidenceShown': 'Bằng chứng: {evidence}',
    'donors.settlement.change': 'Thay đổi quyết định',
    'donors.settlement.ownerOnly': 'Chủ sở hữu phải xem xét khoản này.',
    'donors.settlement.question': 'Bằng chứng cho thấy gì về khoản {amount} này?',
    'donors.settlement.choice.processor_fee': 'Phí xử lý — tính số tiền gốc nhà tài trợ đã trả',
    'donors.settlement.choice.forgiven': 'Đã xóa nợ — không tính trong thư',
    'donors.settlement.evidence': 'Ghi chú bằng chứng',
    'donors.settlement.evidenceHelp': 'Ghi rõ chứng từ hoặc thông điệp làm căn cứ.',
    'donors.settlement.markUnknown': 'Đánh dấu lại chưa xác định',
    'donors.settlement.choose': 'Chọn mục đích tất toán.',
    'donors.settlement.needsEvidence': 'Nhập ghi chú bằng chứng ít nhất 3 ký tự.',
    'donors.settlement.reason': 'Mục đích tất toán, đặt trên trang Nhà tài trợ',
    'donors.settlement.saved': 'Đã lưu kết quả xem xét. Thư trước đó không đổi; hãy lập thư thay thế nếu thư cần sửa.',
    'donors.settlement.unresolvedTotal': 'Chưa xác định, không tính: {amount}',
    'donors.settlement.forgivenTotal': 'Đã xóa nợ, loại trừ: {amount}',
    'donors.settlement.unresolvedLine': 'Chưa xác định, không tính: {amount}',
    'donors.settlement.forgivenLine': 'Đã xóa nợ, loại trừ: {amount}',
    'donors.status.sent': 'Đã tạo thư {date}',
    'donors.letter': 'Thư (PDF)',
    'donors.letterHelp':
      'Tạo thư sẽ ghi nhận thư cho năm này, và khoản này không còn trong danh sách cần gửi. Thư viết bằng tiếng Anh.',
    'donors.letterReason':
      'Thư cho nhà tài trợ năm {year}, từ trang Nhà tài trợ',
    'donors.letterDone': 'Đã lưu và ghi nhận thư cho {party} ({name}).',
    'donors.col.document': 'Chứng từ',
    'donors.col.date': 'Ngày',
    'donors.col.amount': 'Đã nhận',
    'donors.col.value': 'Trao lại',
    'donors.col.deductible': 'Được khấu trừ',
    'donors.col.letter': 'Thư',
    'donors.acknowledged.yes': 'Đã tạo',
    'donors.acknowledged.no': 'Chưa tạo',
    'donors.value.edit': 'Giá trị trao lại',
    'donors.value.label': 'Giá trị',
    'donors.value.description': 'Đã trao gì',
    'donors.value.placeholder': 'vd. 2 vé lễ hội',
    'donors.value.save': 'Lưu',
    'donors.value.cancel': 'Hủy',
    'donors.value.invalid':
      'Nhập số tiền từ 0 trở lên, tối đa 2 chữ số thập phân.',
    'donors.value.reason': 'Giá trị trao lại, đặt trên trang Nhà tài trợ',
    'donors.value.done': 'Đã lưu giá trị trao lại cho {document}.',
    'donors.inLetter': 'Trong thư',
    'donors.netReceived': 'Thực nhận ròng năm {year}: {amount}',
    'donors.adjustments': 'Điều chỉnh',
    'donors.adjustmentsHelp':
      'Khoản hoàn tiền và khoản bị trả lại toàn bộ được trừ khỏi Thực nhận ròng. Giấy báo có lập trong cùng năm với khoản tài trợ được trừ vào chính khoản đó, cả trong thư; giấy báo có lập vào năm sau thì không, và được liệt kê ở đây.',
    'donors.notInLetter':
      'Không có trong thư: hãy hỏi chuyên viên thuế của bạn.',
    // Issue 219.
    'donors.receivedOnly':
      'Thư và danh sách này tính số tiền đã nhận trong năm. Nếu tổ chức ghi sổ theo phương pháp dồn tích, Form 990 và các Schedule A, B tính khoản đóng góp theo cách khác, nên đừng chép các tổng này sang đó.',
    'donors.writtenOff':
      '{document}: {amount} trong số tiền được tính là đã nhận thực ra đã xóa nợ, không phải tiền trả. Như vậy là đúng nếu đó là phí của công ty thẻ. Nếu bạn đã miễn khoản này cho nhà tài trợ, thư ghi số cao hơn thực tế: hãy hỏi chuyên viên thuế trước khi gửi.',
    'donors.check.toCorrect':
      'thư đã tạo ghi đã nhận {amount} và không còn khớp: hãy tạo thư mới',
    'donors.status.correct': 'Cần sửa thư',
    'donors.changedHow':
      'Một thư đã tạo trước đây không còn khớp với số liệu ở đây. Thư đó giữ nguyên như khi đã gửi. Để đính chính, hãy tạo thư mới ở đây và gửi cho nhà tài trợ, nói rõ thư mới thay cho thư trước.',
    'donors.pledgedHelp':
      'Đã lập hóa đơn nhưng chưa thanh toán đến cuối năm. Thư chỉ tính số tiền đã nhận.',
    'donors.pledged': 'Đã cam kết, chưa nhận',
    'donors.value.needsDescription':
      'Hãy ghi đã trao gì: thư mô tả nó cùng giá trị.',
    'donors.lessReturn': 'trừ {document} ({amount})',
    'donors.returnedInFull': 'đã trả lại toàn bộ:',
    'donors.inKind.title': 'Đóng góp bằng hiện vật',
    'donors.inKind.help':
      'Thư cho quà tặng bằng hiện vật sẽ có sau. Thư mô tả món quà, không ghi giá trị.',
    'donors.inKind.notChecked':
      'Đóng góp bằng hiện vật chưa nằm trong phần kiểm tra này.',
    // Task 91b: Product/UX's follow-up round.
    'donors.notUs':
      'Trang Nhà tài trợ và thư xác nhận dành cho công ty tại Hoa Kỳ.',
    'donors.check.needsAckAndDisclosure':
      'cần thư xác nhận có công bố giá trị {value} đã trao lại',
    'donors.acknowledged.changed': 'Đã tạo với {amount}, đã thay đổi sau đó',
    'donors.value.editFor': 'Giá trị trao lại, {document}',
    'donors.value.overGift': 'Lớn hơn khoản tài trợ',
    'donors.missing.address':
      'Thư đang thiếu địa chỉ công ty. Hãy nhờ agent bổ sung địa chỉ.',
    'donors.missing.ein':
      'Thư đang thiếu EIN của công ty. Hãy nhờ agent bổ sung EIN.',
    'donors.missing.both':
      'Thư đang thiếu địa chỉ và EIN của công ty. Hãy nhờ agent bổ sung cả hai.',
    'donors.laterCreditNote':
      ', giấy báo có cho {gift} (khoản tài trợ năm {year}). Thư năm {year} không thay đổi: hãy hỏi chuyên viên thuế của bạn.',
    'donors.status.madeNothingNow':
      'Đã tạo thư {date} cho {amount}; hiện chưa nhận được gì',
    'donors.unattributed.other':
      '{count} bút toán trên tài khoản đóng góp không ghi nhà tài trợ ({total}):',
    'donors.unattributedHow':
      'Hãy nhờ agent đảo bút toán và nhập lại với nhà tài trợ trên dòng.',
    'contacts.statement': 'Bảng kê công nợ',
    // r36: what a single approval signed it posts.
    'signedPosting.title': 'Bút toán ghi vào sổ cái',
    'signedPosting.help':
      'Được ký cùng quyết định: các dòng sổ cái người duyệt chấp thuận. Chứng từ chỉ được ghi sổ đúng như vậy, nếu không thì không ghi.',
    'signedPosting.col.account': 'Tài khoản',
    'signedPosting.col.party': 'Đối tượng',
    'signedPosting.col.debit': 'Nợ',
    'signedPosting.col.credit': 'Có',
    'signedPosting.col.total': 'Tổng',
    'signedPosting.sameContent':
      'Chứng từ nháp không đổi từ khi xin duyệt: đây vẫn là các dòng của nó.',
    'signedPosting.partyNote':
      'Các dòng đã ký ghi tên đối tượng của chứng từ trên từng tài khoản.',
    'signedPosting.differsTitle': 'Chứng từ nháp giờ ghi sổ khác.',
    'signedPosting.differs':
      '{account}: đã duyệt {approved}, hiện tại {now}. Phê duyệt này đã cũ: hãy yêu cầu agent gửi duyệt lại.',
    'signedPosting.movedTitle': 'Pacioli nay chỉ ghi sổ số tiền thực thu, thực chi.',
    'signedPosting.movedIn': 'Khi gửi duyệt, khoản thanh toán này sẽ ghi {whole} vào {account} rồi ghi {back} ra lại. Nay chỉ ghi một lần {now} vào. Số dư, số nợ được thanh toán và khoản xóa nợ không đổi. Phê duyệt này đã cũ: hãy yêu cầu agent gửi duyệt lại.',
    'signedPosting.movedOut': 'Khi gửi duyệt, khoản thanh toán này sẽ ghi {whole} ra khỏi {account} rồi ghi {back} vào lại. Nay chỉ ghi một lần {now} ra. Số dư, số nợ được thanh toán và khoản xóa nợ không đổi. Phê duyệt này đã cũ: hãy yêu cầu agent gửi duyệt lại.',
    'signedPosting.movedNone': 'Khi gửi duyệt, khoản thanh toán này sẽ ghi {whole} vào và ra {account}. Không có tiền thực thu, thực chi, nên nay không ghi gì vào tài khoản đó. Số dư, số nợ được thanh toán và khoản xóa nợ không đổi. Phê duyệt này đã cũ: hãy yêu cầu agent gửi duyệt lại.',
    'signedPosting.vatDirectTitle':
      'Phương pháp tính thuế GTGT trong Cài đặt nay là trực tiếp, nên khoản thuế này vào chi phí hoặc giá gốc.',
    'signedPosting.vatDeductedTitle':
      'Công ty nay được khấu trừ khoản thuế GTGT này.',
    'signedPosting.vatDeducted':
      'Khi gửi duyệt, thuế GTGT của hóa đơn này nằm trong chi phí hoặc giá gốc. Phương pháp tính thuế hoặc nhóm thuế trong Cài đặt đã thay đổi, nên {amount} nay ghi vào {account}. Số nợ nhà cung cấp không đổi. Phê duyệt này đã cũ: hãy yêu cầu agent gửi duyệt lại.',
    'signedPosting.vatInCostTitle':
      'Pacioli nay tính thuế GTGT không được khấu trừ vào chi phí hoặc giá gốc.',
    'signedPosting.discountMovedTitle': 'Chiết khấu nay đi theo hàng',
    'signedPosting.discountMoved':
      'Khi gửi duyệt, {amount} chiết khấu của hóa đơn này sẽ được trừ vào {account}. Nay khoản đó được trừ theo nơi hàng đã đến: {to}. Số nợ nhà cung cấp không đổi. Phê duyệt này đã cũ: hãy yêu cầu agent gửi duyệt lại.',
    'signedPosting.vatInCost':
      'Khi gửi duyệt, hóa đơn này sẽ ghi {amount} vào {account}. Khoản thuế đó nay được tính vào chi phí hoặc giá gốc. Số nợ nhà cung cấp không đổi. Phê duyệt này đã cũ: hãy yêu cầu agent gửi duyệt lại.',
    'books.oldWriteOffs': 'Số phát sinh thu và chi đều gồm {amount} không thực thu, thực chi: chênh lệch được ghi giảm khi thanh toán. Số dư là đúng.',
    'books.correctedTax.paid': 'Đã sửa: trước khi Pacioli được cập nhật cho đơn vị này ngày {date}, sổ này thể hiện số thuế GTGT phát sinh và số thuế GTGT đã nộp trong kỳ cao hơn {amount}. Số cuối kỳ không đổi.',
    'books.correctedTax.payable': 'Đã sửa: trước khi Pacioli được cập nhật cho đơn vị này ngày {date}, sổ này thể hiện số thuế GTGT phải nộp cao hơn {amount}.',
    'books.correctedTax.refunded': 'Đã sửa: trước khi Pacioli được cập nhật cho đơn vị này ngày {date}, sổ này thể hiện số thuế GTGT đầu vào và số thuế GTGT đã được hoàn trong kỳ cao hơn {amount}. Số cuối kỳ không đổi.',
    'books.correctedTax.keep': 'Hãy giữ lại bản đã ký. Nếu báo cáo tài chính của năm đó đã nộp, hãy nhờ kế toán sửa chữa và thuyết minh trên sổ kế toán của năm phát hiện sai sót.',
    'books.writeOffCosts.notPaid': 'Chi phí gồm {amount} mà khách hàng không trả. Tiền bán hàng vẫn được tính đủ vào doanh thu, dù phần này không thu được. Có được trừ khi tính thuế hay không còn tùy lý do: hãy hỏi kế toán.',
    'books.writeOffCosts.letOff': 'Khoản {amount} mà nhà cung cấp hoặc khách hàng bớt cho đang được ghi giảm chi phí ở đây. Khoản này có thể phải tính vào doanh thu: hãy hỏi kế toán.',
    'books.writeOffCosts.letOffIncome': 'Khoản {amount} mà nhà cung cấp hoặc khách hàng bớt cho đang được ghi giảm chi phí ở đây. Khoản này có thể phải tính vào thu nhập khác: hãy hỏi kế toán.',
    'books.writeOffCosts.notPaidBack': 'Chi phí gồm {amount} mà nhà cung cấp không hoàn lại. Có được trừ khi tính thuế hay không còn tùy lý do: hãy hỏi kế toán.',
    'signedPosting.roundedApart': 'Số tiền ở đây đã làm tròn nên hai cột tổng lệch nhau {difference}. Sổ ghi đúng số lẻ và vẫn cân.',
    'forms.oldWriteOffs': 'Tài khoản {account}: số phát sinh Nợ và Có đều gồm {amount} không thực thu, thực chi: chênh lệch được ghi giảm khi thanh toán. Số dư là đúng.',
    'signedPosting.pricingTitle':
      'Ở trạng thái này, bản nháp sẽ bị từ chối khi ghi sổ.',
    'signedPosting.pricing':
      'Các dòng vẫn như cũ, nhưng giá hoặc phần đổi điểm thưởng đã thay đổi kể từ khi yêu cầu: {why}. Phê duyệt này đã cũ: hãy yêu cầu agent cập nhật bản nháp và xin duyệt lại.',
    'signedPosting.closingTitle': 'Bút toán kết chuyển này đã lỗi thời.',
    'signedPosting.closingWayOut': 'Hãy từ chối, và agent của bạn sẽ lập lại bút toán kết chuyển.',
    'signedPosting.closingApprovedTitle': 'Bút toán kết chuyển này sẽ không được ghi sổ.',
    'signedPosting.closingApprovedWayOut': 'Agent của bạn sẽ bỏ bản nháp này và lập lại, để bạn duyệt.',
    'signedPosting.householdYearStartTitle': 'Không cần bút toán này: hộ kinh doanh không kết chuyển đầu năm từ 4212 sang 4211.',
    'signedPosting.householdYearStartWayOut': 'Hãy từ chối, và agent của bạn sẽ bỏ bản nháp này. Không cần lập bút toán nào thay thế.',
    'signedPosting.householdYearStartWayOutApproved': 'Bút toán sẽ không được ghi sổ. Agent của bạn sẽ bỏ bản nháp này, không cần lập bút toán nào thay thế.',
    'signedPosting.closingWayOutVn': 'Hãy từ chối, và agent của bạn sẽ bỏ bản nháp này cùng các bản nháp kết chuyển khác của năm, kể cả bản nháp ngày đầu năm sau, rồi lập lại bút toán kết chuyển.',
    'signedPosting.closingApprovedWayOutVn': 'Agent của bạn sẽ bỏ bản nháp này cùng các bản nháp kết chuyển khác của năm, kể cả bản nháp ngày đầu năm sau, và lập lại, để bạn duyệt.',
    'vnClose.opening': 'Từ khi lập {entryOf}, đã có bút toán trong năm {from} – {to} được ghi sổ hoặc bị hủy, và',
    'vnClose.notMoved': 'tài khoản {account} hiện có số phát sinh trong năm là {now}, mà {entry} không kết chuyển.',
    'vnClose.moved': 'số phát sinh trong năm của tài khoản {account} nay là {now}, nhưng {entry} kết chuyển {moved}.',
    'vnClose.several.other': 'số liệu trong năm của {count} tài khoản khác với số {entry} kết chuyển:',
    'vnClose.line': '{account}: nay {now}, bút toán kết chuyển {moved}',
    'vnClose.more.other': 'và {count} tài khoản khác.',
    'vnClose.result': 'nay kết quả kinh doanh trong năm là {now}, nhưng {entry} kết chuyển {moved} từ {from} sang {to}.',
    'vnClose.profit': 'lãi {amount}',
    'vnClose.lossNow': 'lỗ {amount}',
    'vnClose.lossMoved': 'lỗ {amount}',
    'vnClose.side.debit': '{amount} (bên Nợ)',
    'vnClose.side.credit': '{amount} (bên Có)',
    'vnClose.thisEntry': 'bút toán này',
    'vnClose.thisEntryOf': 'bút toán này',
    'vnClose.namedEntry': '{name}',
    'vnClose.namedEntryOf': '{name}',
    'closeUnit.notAlone': 'Bút toán kết chuyển {name} không thể được duyệt riêng.',
    'closeUnit.otherEntry': '{name} ({entry}), thuộc cùng lần kết chuyển cuối năm, đã lỗi thời:',
    'closeUnit.entry.income': 'kết chuyển doanh thu sang 911',
    'closeUnit.entry.expense': 'kết chuyển chi phí sang 911',
    'closeUnit.entry.both': 'kết chuyển doanh thu và chi phí sang 911',
    'closeUnit.entry.result': 'kết chuyển kết quả kinh doanh từ 911 sang 4212',
    'closeUnit.entry.yearStart': 'kết chuyển đầu năm sau, từ 4212 sang 4211',
    'closeUnit.wayOut': 'Hãy từ chối yêu cầu này cùng {others}, rồi agent của bạn sẽ bỏ các bản nháp kết chuyển của năm, kể cả bản nháp ngày đầu năm sau, và lập lại bút toán kết chuyển.',
    'closeUnit.yearStartWaits': 'Bút toán này chuyển tiếp kết quả của {name}, nhưng {name} đã lỗi thời:',
    'closeUnit.wayOutApproved': 'Hãy từ chối {others}, rồi agent của bạn sẽ bỏ các bản nháp kết chuyển của năm, kể cả bản nháp ngày đầu năm sau, và lập lại, để bạn duyệt.',
    'closeUnit.refused.other': 'Chưa có gì được duyệt. Khi {ids} đã bị từ chối, agent của bạn sẽ bỏ các bản nháp kết chuyển của năm, kể cả bản nháp ngày đầu năm sau, rồi lập lại bút toán kết chuyển.',
    'batch.itemState.missing': 'đã bị xóa',
    'batch.itemState.cancelled': 'đã hủy',
    'batch.itemState.submitted': 'đã ghi sổ',
    'batch.itemState.changed': 'đã thay đổi kể từ khi yêu cầu',
    'batch.itemState.postsDifferently': 'ghi sổ khác với khi duyệt',
    'batch.itemState.moneyMoved': 'nay chỉ ghi số tiền thực thu, thực chi',
    'batch.itemState.discountMoved':
      'nay trừ chiết khấu theo nơi hàng đã đến',
    'batch.itemState.vatDeducted': 'nay ghi thuế GTGT để được khấu trừ',
    'batch.itemState.vatInCost':
      'nay ghi thuế GTGT vào chi phí hoặc giá gốc',
    'batch.itemState.pricingChanged': 'giá đã thay đổi',
    'batch.itemState.closeOutOfDate': 'bút toán kết chuyển đã lỗi thời',
    'batch.itemState.distributionOutOfDate': 'bản phân phối thu nhập đã lỗi thời',
    'drift.rule.gone': 'chính sách giá {rule} cho {item} không còn nữa',
    'drift.rule.off': 'chính sách giá {rule} cho {item} đã bị tắt',
    'drift.rule.couponOnly':
      'chính sách giá {rule} cho {item} giờ chỉ áp dụng khi có mã giảm giá',
    'drift.rule.changed':
      'chính sách giá {rule} cho {item} đã thay đổi kể từ khi lập nháp',
    'drift.rule.notApplicable':
      'chính sách giá {rule} không còn áp dụng cho {item} (ngày, số lượng hoặc số tiền)',
    // Issue 327: a till session's sales need more uses than are left.
    'couponShort.allows.other': 'Mã giảm giá {code} cho phép dùng {count} lần.',
    'couponShort.used.other': 'Mã đã dùng {count} lần',
    'couponShort.more.other': 'lô này còn {count} lượt bán dùng mã ({names})',
    'couponShort.usedAndHere': '{used}, và {here}.',
    'couponShort.here.other': 'Lô này có {count} lượt bán dùng mã ({names}).',
    'couponShort.elsewhere.other': '{count} lượt bán dùng mã đang chờ ở ca khác.',
    'couponShort.approve': 'Hãy yêu cầu agent nâng số lần dùng lên {limit}, rồi duyệt lô này. Nếu bạn đã từ chối lô, sau đó hãy chọn “{button}” trên trang của ca.',
    'couponShort.postAgain': 'Hãy yêu cầu agent nâng số lần dùng lên {limit}, rồi chọn “{button}” trên trang của lô.',
    'couponShort.nothingApproved': 'Chưa có gì được duyệt.',
    'block.couponsShort': 'mã giảm giá không còn đủ số lần dùng cho các lượt bán',
    'drift.coupon.gone': 'mã giảm giá {code} không còn nữa',
    'drift.coupon.off': 'mã giảm giá {code} đã bị tắt',
    'drift.coupon.usedUp': 'mã giảm giá {code} đã hết lượt dùng',
    'drift.coupon.notApplicable':
      'mã giảm giá {code} không còn áp dụng (ngày hoặc số tiền)',
    'drift.loyaltyPoints':
      'khách hàng hiện chỉ còn {balance} điểm thưởng đổi được vào ngày {date}, không phải {points} điểm như bản nháp',
    'drift.loyaltyProgram.gone': 'chương trình {program} không còn nữa',
    'drift.loyaltyProgram.off': 'chương trình {program} đã bị tắt',
    'drift.loyaltyProgram.usedUp': 'chương trình {program} đã hết lượt dùng',
    'drift.loyaltyProgram.usedUpOf':
      'chương trình {program} đã hết lượt dùng ({used}/{limit} lượt)',
    'signedPosting.pricingSwitchOn':
      'Các dòng vẫn như cũ, nhưng giá hoặc phần đổi điểm thưởng đã thay đổi kể từ khi yêu cầu: {why}. Phê duyệt này đã cũ: hãy yêu cầu agent cập nhật bản nháp và xin duyệt lại, hoặc bật lại {names}.',
    'signedPosting.nothing': 'không có',
    'signedPosting.accountParty': '{account} ({party})',
    'signedPosting.notRecorded':
      'Không được lưu: các phê duyệt trước 12/2026 ký nội dung chứng từ, không ký bút toán.',
    'statement.title': 'Bảng kê công nợ',
    'statement.pdf.view': 'Xem PDF',
    'statement.pdf.hide': 'Ẩn PDF',
    'statement.pdf.print': 'In',
    'statement.pdf.save': 'Lưu PDF',
    'statement.pdf.failed': 'Không tạo được PDF bảng kê ({message}).',
    'statement.pdf.frameTitle': 'PDF bảng kê công nợ: {party}',
    'statement.titleOf': 'Bảng kê công nợ: {party}',
    'statement.intro':
      'Khách hàng hoặc nhà cung cấp còn nợ, hoặc được nợ, bao nhiêu theo sổ cái: số dư đầu kỳ, từng chứng từ kèm số dư lũy kế, số dư cuối kỳ và tuổi nợ.',
    'statement.party': 'Khách hàng hoặc nhà cung cấp',
    'statement.show': 'Xem',
    'statement.ask': 'Nhập khách hàng hoặc nhà cung cấp.',
    'statement.side.label': 'Phía',
    'statement.side.receivable': 'Là khách hàng (phải thu)',
    'statement.side.payable': 'Là nhà cung cấp (phải trả)',
    'statement.sideLine.receivable': 'Phải thu, {from} – {to}',
    'statement.sideLine.payable': 'Phải trả, {from} – {to}',
    'statement.col.date': 'Ngày',
    'statement.col.document': 'Chứng từ',
    'statement.col.kind': 'Loại',
    'statement.col.amount': 'Số tiền',
    'statement.col.balance': 'Số dư',
    'statement.opening': 'Số dư đầu kỳ',
    'statement.closing': 'Số dư cuối kỳ',
    'statement.none': 'Không có chứng từ trong kỳ này.',
    'statement.emptyPeriod':
      'Không có phát sinh với {party} từ {from} đến {to}',
    'statement.emptyPeriodHelp': 'Hãy chọn kỳ khác.',
    'statement.partyUnknown':
      'Không có khách hàng hoặc nhà cung cấp nào tên {party}: hãy kiểm tra lại tên.',
    'statement.against': 'đối trừ {document}',
    'statement.kind.Invoice': 'Hóa đơn',
    'statement.kind.CreditNote': 'Hóa đơn điều chỉnh giảm',
    'statement.kind.DebitNote': 'Hóa đơn điều chỉnh tăng',
    'statement.kind.Receive': 'Thu tiền',
    'statement.kind.Pay': 'Chi tiền',
    'statement.kind.Payment': 'Thanh toán',
    'statement.kind.Journal': 'Bút toán',
    'statement.ageing': 'Tuổi nợ tại ngày {date}',
    'statement.ageingHelp':
      'Các chứng từ còn mở theo số ngày quá hạn, tính từ hạn thanh toán của từng hóa đơn (ngày hóa đơn nếu không có hạn). "Chưa phân bổ" là khoản không đối trừ chứng từ nào.',
    'statement.notDueYet': 'chưa đến hạn',
    'statement.dueOn': 'hạn {date}',
    'statement.bucket.notDue': 'Chưa đến hạn',
    'statement.bucket.1-30': '1–30 ngày',
    'statement.bucket.31-60': '31–60 ngày',
    'statement.bucket.61-90': '61–90 ngày',
    'statement.bucket.over90': 'Trên 90 ngày',
    'statement.bucket.onAccount': 'Chưa phân bổ',
    'statement.bucket.total': 'Tổng',
    'statement.daysOverdue.other': 'quá hạn {count} ngày',
    'statement.problem.title':
      'Bảng kê này không khớp. Đừng gửi cho đến khi được kiểm tra:',
    'statement.problem.difference':
      'Tuổi nợ không khớp với số dư cuối kỳ (máy chủ cũng báo như vậy).',
    'statement.problem.running':
      'Có một số dư lũy kế không bằng số dư trước cộng dòng của nó.',
    'statement.problem.closing':
      'Số dư đầu kỳ cộng các dòng không bằng số dư cuối kỳ.',
    'statement.problem.ageing':
      'Các nhóm tuổi nợ và khoản chưa phân bổ không khớp với tổng và số dư cuối kỳ.',
    'overdue.title': 'Quá hạn',
    'overdue.intro':
      'Các hóa đơn còn mở đã quá hạn tại một ngày, theo khách hàng hoặc nhà cung cấp, kèm số ngày quá hạn và số còn phải trả. Việc gửi nhắc nợ nằm ngoài Pacioli.',
    'overdue.side.label': 'Của ai',
    'overdue.side.receivable': 'Khách hàng',
    'overdue.side.payable': 'Nhà cung cấp',
    'overdue.minDays': 'Quá hạn ít nhất (ngày)',
    'overdue.minDaysRefused': 'Nhập số ngày là số nguyên từ 1 đến {max}.',
    // Task vf1 (issue 153): a view's refusal of a field, by its rule.
    'fieldRefused.required': 'Hãy điền mục này.',
    'fieldRefused.minLength.other': 'Nhập ít nhất {min} ký tự.',
    'fieldRefused.maxLength.other': 'Nhập tối đa {max} ký tự.',
    'fieldRefused.year': 'Nhập một năm, ví dụ {year}.',
    'fieldRefused.pattern': 'Nhập đúng dạng mà ô này yêu cầu.',
    'fieldRefused.date': 'Nhập một ngày.',
    'fieldRefused.calendarDate': 'Nhập một ngày có thật trên lịch.',
    'fieldRefused.wholeRange': 'Nhập số nguyên từ {min} đến {max}.',
    'fieldRefused.wholeAtLeast': 'Nhập số nguyên từ {min} trở lên.',
    'fieldRefused.wholeAtMost': 'Nhập số nguyên không quá {max}.',
    'fieldRefused.whole': 'Nhập một số nguyên.',
    'fieldRefused.number': 'Nhập một số lớn hơn 0, ví dụ 2 hoặc 1,5.',
    'fieldRefused.positive': 'Nhập số tiền lớn hơn 0.',
    'fieldRefused.decimals': 'Dùng tối đa {max} chữ số thập phân.',
    'fieldRefused.money': 'Nhập một số tiền, ví dụ {example}.',
    'fieldRefused.boolean': 'Chọn có hoặc không.',
    'fieldRefused.enum': 'Chọn một trong các lựa chọn.',
    'fieldRefused.minItems.other': 'Chọn ít nhất {min} mục.',
    'fieldRefused.maxItems.other': 'Chọn tối đa {max} mục.',
    'fieldRefused.onOrAfter':
      'Chọn ngày kết thúc từ ngày bắt đầu {date} trở đi.',
    'fieldRefused.unknown':
      'Sổ sách không có mục nào tên “{value}”. Hãy chọn trong danh sách.',
    'fieldRefused.fallback':
      'Không dùng được giá trị này ở đây. Hãy sửa rồi thử lại.',
    'overdue.dueHelp':
      'Số ngày quá hạn tính từ hạn thanh toán của từng hóa đơn (theo điều khoản thanh toán, hoặc đặt trên chứng từ nháp); hóa đơn không có hạn thì tính từ ngày hóa đơn.',
    'overdue.none.receivable.other':
      'Ngày {date}, không khách hàng nào có hóa đơn quá hạn từ {count} ngày trở lên.',
    'overdue.none.payable.other':
      'Ngày {date}, không nhà cung cấp nào có hóa đơn quá hạn từ {count} ngày trở lên.',
    'overdue.summary.receivable.other':
      '{count} khách hàng có hóa đơn quá hạn ngày {date}: còn phải thu {total}.',
    'overdue.summary.payable.other':
      '{count} nhà cung cấp có hóa đơn quá hạn ngày {date}: còn phải trả {total}.',
    'overdue.col.document': 'Chứng từ',
    'overdue.col.date': 'Ngày',
    'overdue.col.due': 'Hạn thanh toán',
    'overdue.col.days': 'Số ngày quá hạn',
    'overdue.col.outstanding': 'Còn lại',
    // Issue 236 round 3: the Collections page and a customer's page.
    'collections.title': 'Thu hồi nợ',
    'collections.intro':
      'Gọi ai trong tuần này, và vì sao: các hóa đơn cần đòi trước, theo thứ tự, dựa trên cách mỗi khách hàng thường trả. Việc gửi nhắc nợ nằm ngoài Pacioli.',
    'collections.everythingOverdue': 'Tất cả khoản quá hạn',
    'collections.within': 'Đến hạn trong (ngày)',
    'collections.withinRefused': 'Nhập số ngày nguyên từ 1 đến {max}.',
    'collections.none': 'Tuần này không có khoản nào cần đòi.',
    'collections.noHistory':
      'Chưa đủ 3 hóa đơn được trả trong {days} ngày qua, nên chưa có độ trễ thông thường: mỗi hóa đơn được dự kiến thu vào ngày đến hạn.',
    'collections.callThisWeek': 'Gọi trong tuần này: {shown} trên {count}',
    'collections.showAll': 'Xem tất cả',
    'collections.showFewer': 'Chỉ xem 3 khoản đầu',
    'collections.totals': 'Toàn bộ danh sách, kể cả khoản chưa hiển thị:',
    'collections.groupTotal': '{group} {count}, {total}',
    'collections.group.A': 'Trễ hơn thường lệ',
    'collections.group.B': 'Quá hạn',
    'collections.group.C': 'Sắp đến hạn',
    'collections.creditLeft': 'Số dư có của khách, {amount}, bù được một phần.',
    'collections.noContact': 'Chưa có số điện thoại hoặc email',
    'collections.howTheyPay': 'Cách khách trả tiền',
    'collections.stretch.title': 'Trả chậm hơn trước',
    'collections.stretch.line':
      '{party}: trung bình trễ {recent} ngày trong 90 ngày qua, trước đó {prior} ngày (chậm hơn {difference} ngày).',
    'collections.stretch.open': 'Còn mở {open}, quá hạn {overdue}.',
    'collections.apart.title': 'Để riêng ({count})',
    'collections.apart.recorded': 'đang ghi nhận thanh toán:',
    'collections.apart.credit': 'số dư có của khách bù đủ (dùng {amount}).',
    'collections.notEnoughHistory.other':
      '{count} khách hàng chưa đủ lịch sử để biết có trả chậm hơn trước hay không.',
    'collections.onTime': 'đúng hạn',
    'collections.daysLate.other': 'trễ {count} ngày',
    'collections.daysEarly.other': 'sớm {count} ngày',
    'collections.usual.customer.other': 'Thường trả {delay} ({count} hóa đơn).',
    'collections.usual.company':
      'Khách này có ít hóa đơn; khách hàng của công ty thường trả {delay}.',
    'collections.overdueDays.other': 'Quá hạn {count} ngày.',
    'collections.dueOn': 'Đến hạn {date}.',
    'collections.expect': 'Dự kiến thu khoảng {date}.',
    'collections.party.intro':
      'Cách khách hàng này trả tiền, từ các khoản thanh toán ghi nhận cho hóa đơn của họ. Chỉ xem.',
    'collections.party.none': 'Chưa có gì được ghi nhận cho khách hàng này.',
    'collections.party.noFigure':
      'Không có khoản thanh toán nào của khách trong {days} ngày qua, nên chưa có số liệu riêng.',
    'collections.party.figure.other':
      'Trung bình {days} ngày sau ngày đến hạn ({count} hóa đơn); số âm là trả sớm.',
    'collections.party.onTime':
      '{percent}% được trả đúng hạn hoặc sớm, tính theo số tiền.',
    'collections.party.noDelay':
      'Chưa có độ trễ thông thường: hóa đơn được dự kiến thu vào ngày đến hạn.',
    'collections.party.open': 'Còn mở {open}, trong đó quá hạn {overdue}.',
    'collections.party.statement': 'Bảng kê công nợ',
    'collections.party.events': 'Các khoản thanh toán từ {from} đến {to}',
    'collections.party.noEvents': 'Không có khoản thanh toán nào trong kỳ này.',
    'collections.party.withoutCash.other':
      '{count} hóa đơn được tất toán không bằng tiền (phân bổ tiền ứng trước, bù trừ hoặc xóa nợ): {amount}, không tính.',
    'collections.col.date': 'Ngày trả',
    'collections.col.invoice': 'Hóa đơn',
    'collections.col.document': 'Chứng từ tất toán',
    'collections.col.due': 'Đến hạn',
    'collections.col.days': 'Số ngày trễ',
    'collections.col.amount': 'Số tiền',
    'collections.col.weight': 'Được tính',
    'collections.noCash': 'không bằng tiền',
    'overdue.toCollections': 'Gọi ai trước',
    // r27: #19, links between invoices and receipts or shipments.
    'links.title': 'Phiếu nhập, phiếu xuất và hóa đơn',
    'links.madeFrom': 'Lập từ',
    'links.transfers': 'Đã nhập hoặc xuất theo hóa đơn này:',
    'links.invoices': 'Hóa đơn lập từ phiếu này:',
    'links.notReceived': 'Chưa nhập kho (theo đơn vị tồn kho)',
    'links.notShipped': 'Chưa xuất kho (theo đơn vị tồn kho)',
    'links.allReceived': 'Đã nhập kho đủ.',
    'links.allShipped': 'Đã xuất kho đủ.',
    'links.col.item': 'Mặt hàng',
    'links.col.quantity': 'Số lượng',
    // r27: #20, where a batch or serial number is.
    'nav.stockTrace': 'Lô và số sê-ri',
    'stock.trace.title': 'Lô hàng và số sê-ri',
    'stock.trace.intro':
      'Lô hàng hoặc số sê-ri đang ở đâu tại một ngày, theo sổ kho, và đã xuất nhập thế nào. Tra một mặt hàng để xem các lô và số sê-ri của nó.',
    'stock.trace.intro.owner': 'Lô hàng hoặc số sê-ri đang ở đâu tại một ngày, và đã xuất nhập thế nào. Tra một mặt hàng để xem các lô và số sê-ri của nó.',
    'stock.trace.kind': 'Tra theo',
    'stock.trace.kind.item': 'Mặt hàng',
    'stock.trace.kind.batch': 'Lô',
    'stock.trace.kind.serial': 'Số sê-ri',
    'stock.trace.find': 'Tìm',
    'stock.trace.ask': 'Nhập mặt hàng, lô hoặc số sê-ri.',
    'stock.trace.notFound': 'Không tìm thấy: {value}',
    'stock.trace.made': 'Ngày sản xuất',
    'stock.trace.expires': 'Hạn dùng',
    'stock.trace.where': 'Vị trí ngày {date}',
    'stock.trace.noneHere': 'Không còn tồn kho ngày {date}.',
    'stock.trace.notInStock': 'Không còn trong kho',
    'stock.trace.status': 'Trạng thái',
    'stock.trace.inconsistent':
      'Trạng thái đã lưu ({status}) và sổ kho không khớp. Báo cho người quản lý kho.',
    'stock.trace.disagree': 'trạng thái và sổ kho không khớp',
    'stock.trace.movements': 'Xuất nhập',
    'stock.trace.noMovements': 'Chưa có xuất nhập đến ngày này.',
    'stock.trace.document': 'Chứng từ',
    'stock.trace.batches': 'Các lô',
    'stock.trace.serials': 'Số sê-ri ({inStock} trong kho)',
    'stock.trace.noBatches': 'Mặt hàng này không có lô.',
    'stock.trace.noSerials': 'Mặt hàng này không có số sê-ri.',
    'stock.serialStatus.Active': 'Đang trong kho',
    'stock.serialStatus.Inactive': 'Chưa nhập kho',
    'stock.serialStatus.Delivered': 'Đã giao',
    'status.invalid': 'KHÔNG HỢP LỆ',
    'status.unverifiable': 'Cần xin duyệt lại',

    'flag.unbalanced': 'Tổng không cân',
    'flag.unbalancedDocs': 'Có chứng từ không cân',
    'flag.integrity': 'Lỗi toàn vẹn',
    'flag.vatWrongSide': 'Sai mẫu thuế',
    'flag.vatCut': 'Hết thuế suất 8%',
    'flag.vatCutLeft': 'Có thể phải là 8%',
    'flag.vatNotDeducted': 'Thuế GTGT không khấu trừ',
    'flag.vatOnDirectSale':
      'Hóa đơn bán ra có thuế GTGT',
    'flag.vatInCostLeft':
      'Để lại số dư trên 3389',
    'vatCut.titleEnded': 'Thuế GTGT 8% sau khi đã hết hiệu lực',
    'vatCut.titleKept': 'Giữ thuế GTGT 8% trên hóa đơn ghi ngày sau',
    'vatNotDeducted.title':
      'Thuế GTGT không được khấu trừ',
    'vatNotDeducted.who.micro':
      'Công ty nộp thuế GTGT theo tỷ lệ % trên doanh thu (nhóm {group}) nên không được khấu trừ thuế GTGT đầu vào.',
    'vatNotDeducted.who.household':
      'Hộ kinh doanh không được khấu trừ thuế GTGT đầu vào.',
    'vatNotDeducted.who.landlord':
      'Cá nhân cho thuê bất động sản không được khấu trừ thuế GTGT đầu vào.',
    'vatNotDeducted.who.direct':
      'Công ty tính thuế GTGT theo phương pháp trực tiếp nên không được khấu trừ thuế GTGT đầu vào.',
    'vatNotDeducted.puts':
      'Chứng từ này ghi {amount} vào tài khoản 133 như thể được khấu trừ. Khoản thuế này phải tính vào chi phí hoặc giá gốc.',
    'vatNotDeducted.putsMany':
      '{count} chứng từ trong lô ghi tổng cộng {amount} vào tài khoản 133 như thể được khấu trừ. Khoản thuế này phải tính vào chi phí hoặc giá gốc.',
    'vatNotDeducted.approvedEntry':
      'Bút toán đã duyệt không thể sửa hoặc bỏ. Hãy để bút toán được ghi sổ, rồi bảo trợ lý hủy và lập lại, ghi khoản thuế GTGT vào tài khoản chi phí hoặc tài sản thay cho tài khoản 133. Nếu khi đó tháng đã khóa sổ, hoặc bút toán liên quan đến hàng tồn kho, hãy hỏi kế toán trước.',
    'vatNotDeducted.eachListed': 'Với từng chứng từ được liệt kê:',
    'vatNotDeducted.each':
      'Hãy từ chối lô này. Sau đó, với từng chứng từ được liệt kê:',
    'vatNotDeducted.incomeTax':
      'Nếu để như vậy, chi phí bị thấp và thuế thu nhập tính ra bị cao.',
    'vatNotDeducted.reject.entry':
      'Hãy từ chối và bảo trợ lý ghi khoản thuế GTGT vào tài khoản chi phí hoặc tài sản thay cho tài khoản 133. Với hàng tồn kho, hãy hỏi kế toán trước.',
    'vatNotDeducted.template':
      'Chứng từ này lập từ mẫu định kỳ {name}: hãy bảo trợ lý sửa cả mẫu đó, nếu không lần sau sẽ lại như vậy.',
    'vatNotDeducted.draft.entry':
      'Hãy bảo trợ lý ghi khoản thuế GTGT vào tài khoản chi phí hoặc tài sản thay cho tài khoản 133. Với hàng tồn kho, hãy hỏi kế toán trước.',
    'vatOnSale.title':
      'Hóa đơn bán ra có cộng thuế GTGT',
    'vatOnSale.see':
      'Xem cách xử lý',
    'vatOnSale.who.direct':
      'Công ty tính thuế GTGT theo phương pháp trực tiếp nên giá bán không cộng thêm thuế và hóa đơn bán ra không có dòng thuế GTGT.',
    'vatOnSale.who.micro':
      'Theo nhóm thuế của công ty, thuế GTGT tính theo tỷ lệ % trên doanh thu nên giá bán không cộng thêm thuế và hóa đơn bán ra không có dòng thuế GTGT.',
    'vatOnSale.who.household':
      'Hộ, cá nhân kinh doanh nộp thuế GTGT theo tỷ lệ % trên doanh thu nên giá bán không cộng thêm thuế và hóa đơn bán ra không có dòng thuế GTGT.',
    'vatOnSale.books':
      'Hóa đơn này ghi {amount} vào thuế GTGT phải nộp (33311).',
    'vatOnSale.booksMany':
      '{count} hóa đơn này ghi tổng cộng {amount} vào thuế GTGT phải nộp (33311).',
    'vatOnSale.since':
      'Nếu hàng đã giao hoặc dịch vụ đã hoàn thành trước ngày {day}, khi bạn còn khấu trừ thuế GTGT, thì số thuế này đúng. Hãy giữ nguyên và bảo trợ lý ghi ngày giao lên hóa đơn. Hãy hỏi kế toán xem số thuế này có thuộc tờ khai của kỳ giao hàng không.',
    'vatOnSale.sinceTaxpayer':
      'Nếu hàng đã giao hoặc dịch vụ đã hoàn thành trước ngày {day}, khi cơ sở của bạn còn thuộc loại hình khác, hãy hỏi kế toán xem ai lập hóa đơn cho lần bán này và ghi thuế GTGT thế nào.',
    'vatOnSale.askMethod':
      'Hàng giao hoặc dịch vụ hoàn thành ngày {day}, khi bạn còn nộp thuế GTGT theo tỷ lệ % trên doanh thu, nhưng hóa đơn lập sau khi bạn chuyển sang khấu trừ thuế. Trước khi thay đổi, hãy hỏi kế toán xem thuế GTGT của lần bán này tính theo tỷ lệ % trên doanh thu hay theo thuế suất trên hóa đơn.',
    'vatOnSale.askTaxpayer':
      'Hàng giao hoặc dịch vụ hoàn thành ngày {day}, nhưng hóa đơn lập sau khi chuyển giữa công ty và hộ kinh doanh hoặc cá nhân cho thuê. Trước khi thay đổi, hãy hỏi kế toán xem ai lập hóa đơn cho lần bán này và ghi thuế GTGT thế nào.',
    'vatOnSale.askMethodMany':
      'Hàng giao hoặc dịch vụ hoàn thành khi bạn còn nộp thuế GTGT theo tỷ lệ % trên doanh thu, nhưng hóa đơn lập sau khi bạn chuyển sang khấu trừ thuế. Trước khi thay đổi, hãy hỏi kế toán xem thuế GTGT của các lần bán này tính theo tỷ lệ % trên doanh thu hay theo thuế suất trên hóa đơn.',
    'vatOnSale.askTaxpayerMany':
      'Hàng giao hoặc dịch vụ hoàn thành trước khi chuyển giữa công ty và hộ kinh doanh hoặc cá nhân cho thuê, nhưng hóa đơn lập sau đó. Trước khi thay đổi, hãy hỏi kế toán xem ai lập hóa đơn cho các lần bán này và ghi thuế GTGT thế nào.',
    'vatOnSale.documentDay':
      '{name}, giao ngày {day}',
    'vatOnSale.issued':
      'Khách đã nhận hóa đơn số {number}. Hãy hỏi kế toán trước khi quyết định: phải điều chỉnh hoặc thay thế hóa đơn đó trước, và có thể vẫn phải nộp số thuế ghi trên hóa đơn.',
    'vatOnSale.issuedMany':
      'Với các chứng từ này, khách đã nhận hóa đơn. Hãy hỏi kế toán trước khi quyết định: phải điều chỉnh hoặc thay thế hóa đơn đó trước, và có thể vẫn phải nộp số thuế ghi trên hóa đơn.',
    'vatOnSale.document':
      '{name}, hóa đơn số {number}',
    'vatOnSale.reject':
      'Nếu khách đã nhận hóa đơn có thuế GTGT, hãy hỏi kế toán trước. Nếu chưa, hãy từ chối và bảo trợ lý nhập lại không có thuế, theo đúng tổng số tiền khách trả.',
    'vatOnSale.change':
      'Nếu khách đã nhận hóa đơn có thuế GTGT, hãy hỏi kế toán trước. Nếu chưa, hãy bảo trợ lý nhập lại không có thuế, theo đúng tổng số tiền khách trả.',
    'vatOnSale.items':
      'Mặt hàng có thuế riêng: trợ lý bỏ thuế đó trước và đặt giá mặt hàng bằng tổng số tiền đó. Giá tại quầy cũng thay đổi theo.',
    'vatOnSale.itemsGroup':
      'Nhóm của mặt hàng cũng có thuế mà trợ lý không đổi được: trợ lý tạo lại mặt hàng không thuộc nhóm nào, theo giá đủ khách trả, và từ nay bán mặt hàng mới đó.',
    'vatOnSale.prices':
      'Bảng giá hoặc chính sách giá cũng có số tiền cho mặt hàng này: trợ lý tăng số tiền đó thêm đúng phần thuế.',
    'vatOnSale.till':
      'Khách đã trả tiền và quầy đã kiểm đếm tiền, nên đừng từ chối ca bán hàng vì lý do này. Hãy duyệt, rồi đưa cho kế toán danh sách “{list}” trong Báo cáo.',
    'vatOnSale.tillItems':
      'Hãy bảo trợ lý bỏ thuế của các mặt hàng đã bán và đặt giá bằng số tiền khách trả, để các lần bán sau đúng.',
    'vatInCost.title':
      'Thuế GTGT tính vào chi phí hoặc giá gốc',
    'vatInCost.is':
      'Thuế GTGT của hóa đơn này, {amount}, được tính vào chi phí hoặc giá gốc.',
    'vatInCost.selfOwed':
      'Trong đó {vat} là thuế GTGT mà bạn phải tự nộp cho cơ quan thuế; nhà cung cấp không thu khoản này. Bạn không được khấu trừ nên số đó được tính vào chi phí hoặc giá gốc. Nếu chưa kê khai, hãy hỏi kế toán phải khai trên tờ khai nào và hạn nộp.',
    'vatInCost.isMany':
      'Thuế GTGT của {count} hóa đơn này, tổng cộng {amount}, được tính vào chi phí hoặc giá gốc.',
    'vatInCost.priceMore':
      '{item}: hóa đơn này, gồm cả thuế GTGT, cao hơn phiếu nhập kho {receipts} là {amount}. Số này sẽ nằm lại ở hàng đã nhận chưa có hóa đơn (3389). Hãy đối chiếu cả hai với hóa đơn của nhà cung cấp và bảo trợ lý sửa chứng từ sai. Nếu đã bán một phần hàng, hãy hỏi kế toán trước.',
    'vatInCost.priceLess':
      '{item}: hóa đơn này, gồm cả thuế GTGT, thấp hơn phiếu nhập kho {receipts} là {amount}. Số này sẽ nằm lại ở hàng đã nhận chưa có hóa đơn (3389). Hãy đối chiếu cả hai với hóa đơn của nhà cung cấp và bảo trợ lý sửa chứng từ sai. Nếu đã bán một phần hàng, hãy hỏi kế toán trước.',
    'vatInCost.otherReceipt':
      '{item} đã nhập kho theo {receipts}, nhưng hóa đơn này không lập từ phiếu đó. {amount} sẽ nằm lại ở hàng đã nhận chưa có hóa đơn (3389). Hãy bảo trợ lý bỏ hóa đơn nháp này và lập lại từ phiếu nhập kho.',
    'vatInCost.otherReceiptPrice':
      '{item} đã nhập kho theo {receipts}, nhưng hóa đơn này không lập từ phiếu đó. Một khoản chênh lệch sẽ nằm lại ở hàng đã nhận chưa có hóa đơn (3389). Hãy bảo trợ lý bỏ hóa đơn nháp này và lập lại từ phiếu nhập kho.',
    'vatInCost.receiptsFit':
      '{item}: có nhiều phiếu nhập kho phù hợp ({receipts}). Hãy cho trợ lý biết phiếu nào đã nhập số hàng này và bảo trợ lý lập hóa đơn từ phiếu đó. Nếu không, thuế GTGT sẽ nằm lại ở hàng đã nhận chưa có hóa đơn (3389).',
    'vatInCost.severalReceipts':
      '{item} đã nhập kho theo {receipts}, mà một hóa đơn chỉ lập được từ một phiếu nhập kho. Một khoản chênh lệch sẽ nằm lại ở hàng đã nhận chưa có hóa đơn (3389). Hãy bảo trợ lý hủy các phiếu này, lập lại theo giá đã gồm thuế GTGT, rồi lập lại hóa đơn. Nếu đã bán một phần hàng, hãy hỏi kế toán trước.',
    'vatInCost.notReceived':
      '{item}: chưa có phiếu nhập kho. Khi hóa đơn này đã ghi sổ, hãy bảo trợ lý lập phiếu nhập kho từ hóa đơn, để hàng nhập kho theo giá đã gồm thuế GTGT.',
    'vatInCost.billed':
      '{item}: phiếu nhập kho {receipts} đã có hóa đơn, và còn số hàng hiện chưa thuộc hóa đơn nào. Nếu hóa đơn này là cho số hàng đó, đừng nhập kho lần nữa. Thuế GTGT của hóa đơn này không được cộng vào giá gốc của hàng: khi hóa đơn đã ghi sổ, hãy hỏi kế toán về số tiền nằm lại ở hàng đã nhận chưa có hóa đơn (3389). Nếu hàng về trong một lần giao khác chưa được ghi, hãy bảo trợ lý lập phiếu nhập kho từ hóa đơn này sau khi ghi sổ.',
    'vatInCost.noted':
      '{item}: hàng đã nhập kho theo {receipts}, và chứng từ trả lại hàng mua đã trừ {units} đơn vị khỏi hóa đơn của phiếu đó. Nếu hóa đơn này là cho số hàng đó, đừng nhập kho lần nữa. Nếu cùng giá với hóa đơn đầu tiên thì không cần làm gì thêm. Nếu khác giá, khoản chênh lệch nằm lại ở hàng đã nhận chưa có hóa đơn (3389): hãy hỏi kế toán cách xử lý. Nếu hàng về trong một lần giao khác chưa được ghi, hãy bảo trợ lý lập phiếu nhập kho từ hóa đơn này sau khi ghi sổ.',
    'vatInCost.priceAgain':
      '{item}: hóa đơn này có giá khác phiếu nhập kho {receipts}. Nếu hóa đơn của nhà cung cấp ghi như vậy, hãy giữ nguyên. Hàng giữ giá ban đầu, và {amount} nằm lại ở hàng đã nhận chưa có hóa đơn (3389): hãy hỏi kế toán cách xử lý số này.',
    'vatInCost.earlierYear':
      '{amount} thuế GTGT là của hàng đã xuất kho trong năm tài chính trước. Hóa đơn này sẽ tính số đó vào chi phí năm nay. Hãy hỏi kế toán trước khi ghi sổ.',
    'vatInCost.reject':
      'Để sửa, hãy từ chối trước.',
    'vatInCost.rejectBatch':
      'Để sửa các hóa đơn này, hãy từ chối lô này trước.',
    'vatInCost.approved':
      'Yêu cầu này đã được duyệt, nên hãy bảo trợ lý đừng ghi sổ cho đến khi xử lý xong.',
    'vatCutLeft.title': 'Thuế GTGT 10% cho hàng hóa, dịch vụ đã giao khi còn áp dụng 8%',
    'vatCutLeft.approval':
      'Hãy kiểm tra thuế suất của hàng hóa, dịch vụ này khi giao. Nếu là 10%, ghi chú này không phải là lý do để từ chối: một số hàng hóa, dịch vụ không được giảm còn 8%. Nếu là 8%, khách sẽ trả thừa thuế GTGT: hãy từ chối yêu cầu này và bảo trợ lý lập lại hóa đơn với mức 8%.',
    'vatCutLeft.batch':
      'Hãy kiểm tra thuế suất của hàng hóa, dịch vụ này khi giao. Nếu là 10%, ghi chú này không phải là lý do để từ chối: một số hàng hóa, dịch vụ không được giảm còn 8%. Nếu là 8%, khách sẽ trả thừa thuế GTGT: hãy từ chối lô này và bảo trợ lý lập lại hóa đơn đó với mức 8%.',
    'vatCutLeft.draft':
      'Hãy kiểm tra thuế suất của hàng hóa, dịch vụ này khi giao. Nếu là 10%, thì không cần làm gì: một số hàng hóa, dịch vụ không được giảm còn 8%. Nếu là 8%, khách sẽ trả thừa thuế GTGT: hãy bảo trợ lý lập lại hóa đơn với mức 8%.',
    'vatCutLeft.issued':
      'Hãy kiểm tra thuế suất của hàng hóa, dịch vụ này khi giao. Nếu là 10%, ghi chú này không phải là lý do để từ chối: một số hàng hóa, dịch vụ không được giảm còn 8%. Nếu là 8%, khách bị tính thừa thuế GTGT, và phải lập hóa đơn điều chỉnh hoặc thay thế cho chính hóa đơn GTGT đã lập. Pacioli giữ bản nháp này đúng như hóa đơn đã lập: từ chối không làm hóa đơn đó được điều chỉnh. Hãy hỏi kế toán.',
    'vatCutLeft.part':
      'Nếu đến lúc đó chỉ một phần của dòng đã xuất, phần đó phải lập hóa đơn riêng ở mức 8%, phần còn lại lập hóa đơn khác ở mức 10%.',
    'vatCutLeft.unchecked': 'Cách hiểu này chưa được kế toán xác nhận.',
    'vatReturn.cutTitle':
      'Mức 8% sau khi hết hiệu lực',
    'vatReturn.cutWhy':
      'Các hóa đơn này tính thuế 8% và ghi ngày sau ngày cuối của thuế suất đó. Tờ khai tính theo số đã ghi sổ. Mức 8% vẫn có thể đúng nếu hàng đã giao hoặc dịch vụ đã hoàn thành chậm nhất ngày đó. Hãy hỏi kế toán trước khi nộp. Nếu hóa đơn của nhà cung cấp sai thì nhà cung cấp điều chỉnh hoặc thay thế.',
    'vatReturn.cutKept':
      'Các hóa đơn bán này giữ mức 8% vì đã giao khi thuế suất còn hiệu lực. Tờ khai tính theo ngày ghi sổ. Hãy hỏi kế toán xem thuế của chúng có thuộc tờ khai của kỳ giao hàng không.',
    'vatCutRow.showAll':
      'Xem tất cả {n}',
    'vatCutRow.fewer':
      'Thu gọn',
    'vatMethodRow.title': 'Phương pháp tính thuế GTGT',
    'vatMethodRow.notSaved':
      'Chưa lưu. Hóa đơn mua vào đang được ghi như thể công ty được khấu trừ thuế GTGT.',
    'vatMethodRow.saved': '{method}, từ ngày {date}.',
    'vatMethodRow.savedNow': 'Đã lưu: {method}, từ ngày {date}.',
    'vatMethodRow.name.deduction': 'Phương pháp khấu trừ',
    'vatMethodRow.name.direct': 'Phương pháp trực tiếp',
    'vatMethodRow.option.deduction':
      'Phương pháp khấu trừ. Lấy thuế GTGT bán ra trừ thuế GTGT mua vào.',
    'vatMethodRow.option.direct':
      'Phương pháp trực tiếp. Thuế GTGT tính theo tỷ lệ % trên doanh thu. Thuế GTGT mua vào tính vào chi phí hoặc giá gốc.',
    'vatMethodRow.choose': 'Chọn phương pháp tính thuế GTGT',
    'vatMethodRow.notSure':
      'Chưa rõ? Xem tờ khai thuế GTGT gần nhất: mẫu 01/GTGT là phương pháp khấu trừ, mẫu 04/GTGT là phương pháp trực tiếp. Nếu chưa nộp tờ khai nào, hãy hỏi kế toán.',
    'vatMethodRow.required': 'Hãy chọn một trong hai phương pháp.',
    'vatMethodRow.from': 'Áp dụng từ ngày',
    'vatMethodRow.january':
      'Thông thường, phương pháp mới áp dụng từ ngày 1 tháng 1. Hãy hỏi kế toán về ngày này.',
    'vatMethodRow.firstDay':
      'Trước đây công ty dùng phương pháp kia? Hãy chọn ngày bắt đầu áp dụng phương pháp này.',
    'vatMethodRow.wrongDay':
      'Hãy chọn ngày {date}, hoặc ngày đầu của một tháng sau đó.',
    'vatMethodRow.firstReason': 'Chọn phương pháp tính thuế GTGT lần đầu',
    'vatMethodRow.months.direct':
      'Việc này làm thay đổi tờ khai thuế GTGT kỳ {months}: Pacioli không còn lập mẫu 01/GTGT cho các tháng đó.',
    'vatMethodRow.months.deduction':
      'Việc này làm thay đổi tờ khai thuế GTGT kỳ {months}: Pacioli lập mẫu 01/GTGT cho các tháng đó.',
    'vatMethodRow.filed':
      'Nếu đã nộp tờ khai 01/GTGT cho một trong các tháng này, hãy hỏi kế toán trước khi lưu.',
    'vatMethodRow.filedPurchases':
      'Nếu đã kê khai thuế GTGT của các chứng từ mua này trên tờ khai 01/GTGT, hãy hỏi kế toán trước khi lưu.',
    'vatMethodRow.left':
      'Còn {amount} thuế GTGT chưa khấu trừ hết đến ngày {date}. Số này phải bằng chỉ tiêu [43] trên tờ khai cuối cùng. Hãy hỏi kế toán về cách xử lý.',
    'vatMethodRow.started':
      'Thuế GTGT của hàng hóa, dịch vụ mua trước ngày {date} vẫn nằm trong chi phí hoặc giá gốc, kể cả hàng còn tồn kho. Khoản này không được khấu trừ.',
    'vatMethodRow.noteBefore.vat':
      'Chưa lưu phương pháp tính thuế GTGT cho thời gian trước ngày {date}. Thời gian đó được tính như thể công ty được khấu trừ thuế GTGT.',
    'vatMethodRow.noteBefore.cit':
      'Chưa lưu phương pháp tính thuế GTGT cho thời gian trước ngày {date}. Nếu khi đó công ty tính thuế GTGT theo phương pháp trực tiếp, thuế GTGT mua vào thuộc chi phí, và số thuế này có thể đang cao hơn mức đúng.',
    'vatMethodRow.note.vat': 'Lập như thể công ty được khấu trừ thuế GTGT.',
    'vatMethodRow.note.cit':
      'Nếu công ty tính thuế GTGT theo phương pháp trực tiếp, thuế GTGT mua vào thuộc chi phí, và số thuế này có thể đang cao hơn mức đúng.',
    'nav.purchaseVat': 'Thuế GTGT cần kiểm tra',
    'nav.about.purchaseVat':
      'Chứng từ mua và bán đã ghi sổ có thuế GTGT chưa đúng với cách tính thuế của bạn.',
    'purchaseVat.title': 'Thuế GTGT cần kiểm tra',
    'purchaseVat.intro':
      'Dành cho kế toán: chứng từ mua và bán đã ghi sổ có thuế GTGT chưa đúng với cách tính thuế của bạn. Pacioli không tự sửa gì.',
    'purchaseVat.none':
      'Không có chứng từ mua hoặc bán đã ghi sổ nào cần kiểm tra thuế GTGT.',
    'purchaseVat.toCost': 'Thuế GTGT cần chuyển vào chi phí hoặc giá gốc',
    'purchaseVat.balance': 'Tài khoản 133 hiện có {amount}.',
    'purchaseVat.lower':
      'Số dư tài khoản 133 thấp hơn tổng danh sách này. Một phần đã được chuyển hoặc bù trừ bằng bút toán chưa liên kết với chứng từ mua. Hãy kiểm tra trước để không chuyển hai lần.',
    'purchaseVat.earlier':
      'Tài khoản 133 còn có thuế GTGT của thời gian trước ngày {date}, nên số dư không cho biết khoản nào đã được chuyển. Hãy tìm các bút toán chưa liên kết với chứng từ mua để không chuyển hai lần.',
    'purchaseVat.steps': 'Cách xử lý',
    'purchaseVat.askFirst':
      'Trước hết, ba câu hỏi: đã nộp tờ khai thuế GTGT của tháng hoặc quý đó chưa? Tháng đó đã khóa sổ chưa? Đã nộp quyết toán thuế thu nhập của năm đó chưa? Nếu có một câu trả lời là “rồi”, kế toán quyết định và không hủy chứng từ nào.',
    'purchaseVat.again':
      'Nếu cả ba đều chưa: hủy hóa đơn (hủy thanh toán và chứng từ trả lại hàng mua trước; phiếu nhập kho giữ nguyên), rồi ghi lại đúng như hóa đơn của nhà cung cấp, với ngày của nó. Thuế GTGT khi đó vào chi phí hoặc giá gốc.',
    'purchaseVat.entry':
      'Trường hợp còn lại, kế toán ghi một bút toán vào tháng chưa khóa sổ: ghi Có 1331 và liên kết với chứng từ mua. Chứng từ đó sẽ ra khỏi danh sách.',
    'purchaseVat.earlierYear':
      'Chi phí của năm tài chính trước không đương nhiên là chi phí của năm nay. Kế toán có thể khai bổ sung cho năm đó.',
    'purchaseVat.step.cost': 'ghi Nợ tài khoản chi phí đã dùng.',
    'purchaseVat.step.goods':
      'phần đã bán: ghi Nợ 632. Phần còn lại: xuất kho rồi nhập lại theo giá có thuế GTGT, cả hai đối ứng 1331; không ghi bút toán thẳng vào tài khoản kho. Phiếu kho không liên kết được. Danh sách tự trừ, hóa đơn cũ nhất trước.',
    'purchaseVat.step.asset':
      'ghi Nợ tài khoản tài sản đã dùng. Sau đó ghi phần thuế này thành một tài sản riêng, cùng ngày bắt đầu và thời gian khấu hao.',
    'purchaseVat.step.prepaid':
      'ghi Nợ 242. Sau đó lập lịch phân bổ thứ hai từ bút toán đó.',
    'purchaseVat.step.entry':
      'ghi Nợ tài khoản đã ghi chi phí, và liên kết với bút toán đó. Nếu là hàng hóa, làm theo cách xử lý hàng hóa.',
    'purchaseVat.kind.cost': 'Chi phí, dịch vụ',
    'purchaseVat.kind.goods': 'Hàng hóa',
    'purchaseVat.kind.asset': 'Tài sản cố định',
    'purchaseVat.kind.prepaid': 'Chi phí trả trước',
    'purchaseVat.kind.entry': 'Bút toán',
    'purchaseVat.toDeduct':
      'Thuế GTGT cần chuyển ra khỏi chi phí',
    'purchaseVat.deductAgain':
      'Các hóa đơn này được ghi khi đang lưu phương pháp khác. Nếu cả ba đều chưa: hủy từng hóa đơn rồi ghi lại. Thuế GTGT khi đó vào tài khoản 133. Trường hợp còn lại, kế toán quyết định thuế này còn được khấu trừ hay không và ghi một bút toán vào tháng chưa khóa sổ: ghi Nợ 1331 và liên kết với chứng từ mua. Chứng từ đó sẽ ra khỏi danh sách.',
    'purchaseVat.tooMuch': 'đã chuyển thừa',
    'purchaseVat.debitBack':
      'Với bút toán ghi “đã chuyển thừa”: bút toán đã chuyển nhiều hơn số thuế nay cần chuyển của các chứng từ mua liên kết, ví dụ vì đã trả lại hàng. Trước hết, hãy xem bút toán có chuyển cả thuế của chứng từ mua chưa liên kết không. Nếu có, chưa thay đổi gì, kể cả với chứng từ mua đó, và báo kế toán: cần liên kết cả hai chứng từ. Nếu không, và cả ba câu trả lời cho tháng của bút toán đều là “chưa”, hủy bút toán, rồi ghi lại nếu vẫn còn thuế cần chuyển. Trường hợp còn lại, kế toán ghi bút toán ngược lại vào tháng chưa khóa sổ, theo đúng số tiền hiển thị và trên tài khoản mà bút toán đó đã dùng: ghi Nợ 1331 và liên kết với bút toán đó. Khi đó, bút toán không còn trong danh sách. Hàng đã xuất kho rồi nhập lại theo giá có thuế không có trong danh sách này. Nếu phương pháp tính thuế GTGT hoặc nhóm thuế đã được sửa lại sau đó, hãy báo kế toán về số hàng này.',
    'purchaseVat.creditBack':
      'Với bút toán ghi “đã chuyển thừa”: bút toán đã chuyển nhiều hơn số thuế nay cần chuyển của các chứng từ mua liên kết, ví dụ vì đã trả lại hàng. Trước hết, hãy xem bút toán có chuyển cả thuế của chứng từ mua chưa liên kết không. Nếu có, chưa thay đổi gì, kể cả với chứng từ mua đó, và báo kế toán: cần liên kết cả hai chứng từ. Nếu không, và cả ba câu trả lời cho tháng của bút toán đều là “chưa”, hủy bút toán, rồi ghi lại nếu vẫn còn thuế cần chuyển. Trường hợp còn lại, kế toán ghi bút toán ngược lại vào tháng chưa khóa sổ, theo đúng số tiền hiển thị và trên tài khoản mà bút toán đó đã dùng: ghi Có 1331 và liên kết với bút toán đó. Khi đó, bút toán không còn trong danh sách.',
    'purchaseVat.document': 'Chứng từ',
    'purchaseVat.date': 'Ngày',
    'purchaseVat.supplier': 'Nhà cung cấp',
    'purchaseVat.what': 'Nội dung',
    'purchaseVat.vat': 'Thuế GTGT',
    'purchaseVat.total': 'Tổng cộng',
    'purchaseVat.closed': 'Đã khóa sổ',
    'purchaseVat.lessNote': 'đã trừ chứng từ trả lại hàng mua',
    'vatMethodRow.purchases.direct.other':
      '{count} chứng từ mua đã ghi sổ vẫn để thuế GTGT ({amount}) ở tài khoản 133. Sau khi lưu, xem danh sách tại “Thuế GTGT cần kiểm tra” trong Báo cáo.',
    'vatMethodRow.purchases.deduction.other':
      '{count} chứng từ mua đã ghi sổ vẫn để thuế GTGT ({amount}) trong chi phí hoặc giá gốc. Sau khi lưu, xem danh sách tại “Thuế GTGT cần kiểm tra” trong Báo cáo.',
    'purchaseVat.count.other': '{count} chứng từ, {amount} thuế GTGT.',
    'salesVat.title':
      'Hóa đơn bán ra có cộng thuế GTGT',
    'salesVat.why':
      'Vào ngày bán, bạn nộp thuế GTGT theo tỷ lệ % trên doanh thu nên không phải nộp số thuế này theo cách đó.',
    'salesVat.askFirst':
      'Trước hết, ba câu hỏi cho từng lần bán: khách đã nhận hóa đơn có thuế GTGT chưa? Đã nộp tờ khai thuế GTGT của tháng hoặc quý đó chưa? Tháng đó đã khóa sổ chưa? Nếu có một câu trả lời là “rồi”, kế toán quyết định và không hủy chứng từ nào.',
    'salesVat.again':
      'Nếu cả ba là “chưa” và không phải bán tại quầy: hủy hóa đơn bán ra (hủy các khoản thanh toán và chứng từ trả lại trước). Nhập lại không có thuế, theo đúng tổng số tiền khách đã trả, rồi nhập lại khoản thanh toán.',
    'salesVat.entry':
      'Nếu không, kế toán có thể lập bút toán trong một tháng còn mở của cùng năm tài chính: Nợ 33311, Có 511, bằng số thuế hiển thị. Bút toán được liên kết với hóa đơn bán ra, nhờ đó hóa đơn không còn trong danh sách.',
    'salesVat.entrySession':
      'Với một ca bán hàng, chỉ cần một bút toán, liên kết với một hóa đơn bất kỳ của ca.',
    'salesVat.ownVat':
      'Số thuế GTGT thực sự phải nộp, theo tỷ lệ % trên tổng số tiền bán, là một bút toán khác: Nợ 511, Có 33311.',
    'salesVat.issued':
      'Nếu khách đã nhận hóa đơn có thuế GTGT, chưa lập bút toán nào. Phải điều chỉnh hoặc thay thế hóa đơn đó trước, và có thể vẫn phải nộp số thuế ghi trên hóa đơn.',
    'salesVat.earlierYear':
      'Nếu năm tài chính của lần bán đã kết thúc, kế toán quyết định cách điều chỉnh quyết toán của năm đó.',
    'salesVat.items':
      'Các mặt hàng này vẫn cộng thuế GTGT vào lần bán sau. Hãy bảo trợ lý bỏ thuế và đặt giá bằng số tiền khách trả. Số tiền trong bảng giá hoặc chính sách giá cũng tăng thêm đúng phần thuế.',
    'salesVat.item':
      '{item}: không có {tax}, giá {rate}',
    'salesVat.itemNoPrice':
      '{item}: không có {tax}',
    'salesVat.itemGroup':
      'Nhóm {group} cũng có thuế: trợ lý tạo lại mặt hàng này không thuộc nhóm nào, theo giá này.',
    'salesVat.since':
      'Nếu hàng của một lần bán đã giao, hoặc dịch vụ đã hoàn thành, trước ngày {day}, khi bạn còn khấu trừ thuế GTGT, thì thuế của lần bán đó đúng: hãy để nguyên. Hóa đơn đó vẫn nằm trong danh sách này. Hãy hỏi kế toán xem số thuế này có thuộc tờ khai của kỳ giao hàng không.',
    'salesVat.sinceTaxpayer':
      'Nếu hàng của một lần bán đã giao, hoặc dịch vụ đã hoàn thành, trước ngày {day}, khi cơ sở của bạn còn thuộc loại hình khác, hãy để nguyên lần bán đó. Hãy hỏi kế toán xem ai lập hóa đơn cho lần bán đó và ghi thuế GTGT thế nào.',
    'salesVat.askedTitle':
      'Hỏi kế toán trước',
    'salesVat.others':
      'Các lần bán còn lại',
    'salesVat.othersSteps':
      'Cách xử lý các lần bán còn lại',
    'salesVat.askRow':
      'hỏi kế toán trước',
    'salesVat.customer':
      'Khách hàng',
    'salesVat.session':
      'Ca bán hàng {name}',
    'salesVat.hasInvoice':
      'khách đã nhận hóa đơn số {number}',
    'salesVat.lessNote':
      'đã trừ chứng từ hàng bán bị trả lại',
    'salesVat.yearEnded':
      'Năm tài chính đã kết thúc',
    'salesVat.count.other':
      '{count} dòng, {amount} thuế GTGT.',
    'salesVat.sales.other':
      '{count} hóa đơn; bút toán có thể liên kết',
    'vatCutRow.title':
      'Thuế suất GTGT 8%',
    'vatCutRow.applies':
      'Áp dụng đến hết ngày {date} ({basis})',
    'vatCutRow.ended':
      'Đã hết hiệu lực sau ngày {date} ({basis})',
    'vatCutRow.help':
      'Sau ngày đó, hóa đơn bán mới ở mức 8% bị từ chối, trừ khi hàng hoặc dịch vụ đã giao trong thời gian áp dụng. Hóa đơn của nhà cung cấp được giữ nguyên.',
    'vatCutRow.none':
      'Không có gì trên sổ đang dùng mức 8%.',
    'vatCutRow.still':
      'Vẫn đang dùng mức 8%:',
    'vatCutRow.list.items':
      'Mặt hàng ({n}):',
    'vatCutRow.list.recurring':
      'Chứng từ định kỳ ({n}):',
    'vatCutRow.list.orders':
      'Đơn hàng đang mở ({n}):',
    'vatCutRow.list.quotes':
      'Báo giá đang mở ({n}):',
    'vatCutRow.list.drafts':
      'Bản nháp ghi ngày sau khi hết hiệu lực ({n}):',
    'vatCutRow.more':
      ' và {n} mục khác',
    'vatCutRow.next':
      'Hãy hỏi kế toán mỗi mặt hàng sẽ chịu thuế suất nào (thông thường là 10%), rồi bảo trợ lý đổi khi mức 8% đã hết hiệu lực.',
    'vatCutRow.formHelp':
      'Chỉ ghi khi Nhà nước đã công bố. Hóa đơn bán trong những ngày đó sẽ được dùng mức 8%. Chứng từ đã lập không thay đổi.',
    'vatCutRow.cleared':
      'Không có gia hạn. Khi lưu, phần đã ghi sẽ được bỏ.',
    'vatCutRow.row':
      'Lần gia hạn {n}',
    'vatCutRow.through':
      'Ngày cuối áp dụng 8%',
    'vatCutRow.from':
      'Ngày đầu áp dụng 8% (không bắt buộc)',
    'vatCutRow.fromHelp':
      'Để trống nếu không bị gián đoạn: khi đó tính từ ngày liền sau ngày hết hiệu lực.',
    'vatCutRow.basis':
      'Nghị quyết hoặc nghị định',
    'vatCutRow.basisHelp':
      'Ghi cả số hiệu, ví dụ Nghị định 174/2025/NĐ-CP.',
    'vatCutRow.add':
      'Thêm lần gia hạn',
    'vatCutRow.remove':
      'Bỏ',
    'vatCutRow.removeLabel':
      'Bỏ lần gia hạn {n}',
    'vatCutRow.need.through':
      'Hãy nhập ngày cuối.',
    'vatCutRow.need.basis':
      'Hãy nhập nghị quyết hoặc nghị định.',
    'vatCutRow.wrong.from':
      'Ngày đầu phải sau ngày cuối hiện tại và trong vòng một năm. Hãy kiểm tra năm.',
    'vatCutRow.wrong.through':
      'Ngày cuối phải từ ngày đầu trở đi, trong vòng hai năm, và sau ngày cuối hiện tại. Hãy kiểm tra năm.',
    'vatCutRow.wrong.basis':
      'Hãy ghi cả số hiệu văn bản.',
    'vatCutRow.saved':
      'Đã lưu. Ghi nhận là {id}.',
    'till.vatCut.title':
      'Thuế suất 8% đã hết hiệu lực',
    'till.vatCut.body':
      'Vẫn đang bán với mức 8%, đã hết hiệu lực sau ngày {date}: {items}. Bạn cứ bán tiếp. Hãy báo chủ: các mặt hàng này cần đổi thuế suất.',

    'batch.title': 'Lô {id}',
    'batch.action':
      'Phê duyệt sẽ ghi sổ mọi chứng từ dưới đây, đúng như khi agent yêu cầu.',
    'batch.requested': '{who} yêu cầu lúc {at}',
    'batch.reason': 'Lý do của agent',
    'batch.documents': 'Chứng từ',
    'batch.posted': 'Đã ghi sổ {posted}/{documents}',
    'batch.dates': 'Ngày',
    'batch.hash': 'Mã băm lô',
    'batch.integrity': 'Toàn vẹn',
    'batch.integrityOk': 'Đã kiểm tra: mọi chứng từ khớp mã băm lô',
    'batch.integrityBad': 'LỖI: {problem}. Không phê duyệt.',
    'batch.summary': 'Lô này ghi sổ gì, theo tài khoản',
    'batch.col.account': 'Tài khoản',
    'batch.col.debit': 'Nợ',
    'batch.col.credit': 'Có',
    'batch.total': 'Tổng',
    'batch.unbalanced':
      'Tổng không cân: Nợ {debit}, Có {credit}, chênh lệch {difference}. Không phê duyệt khi chưa giải thích được.',
    'batch.unbalancedPartial':
      '{count} chứng từ chỉ được tóm tắt một phần (xem bên dưới), có thể giải thích chênh lệch; hãy kiểm tra.',
    'batch.partial': 'Tóm tắt một phần',
    'batch.notCovered':
      'Số chứng từ lô này không còn áp dụng: {count}. Nếu duyệt sẽ bị từ chối; hãy đề nghị agent yêu cầu lại.',
    'batch.hasRefused':
      'Có bút toán trong lô này hiện không ghi sổ được nên nếu duyệt sẽ bị từ chối. Mở lô để xem lý do.',
    'batch.notCurrent':
      '{count} chứng từ đã thay đổi sau yêu cầu. Phê duyệt sẽ bị từ chối; hãy yêu cầu agent gửi lại.',
    'batch.closesStale': 'Bút toán kết chuyển đã lỗi thời: {count}.',
    'batch.closesStaleWayOut': 'Hãy từ chối lô này, và agent của bạn sẽ lập lại bút toán kết chuyển.',
    'batch.householdYearStartWayOut': 'Hãy từ chối lô này, và agent của bạn sẽ bỏ bút toán này. Không cần lập bút toán nào thay thế.',
    'batch.householdYearStartRest': 'Sau đó agent sẽ yêu cầu duyệt lại các chứng từ còn lại.',
    'settled.only': '{document} tất toán {amount} của {invoice}, nhưng {invoice} chỉ còn {owes} chưa tất toán.',
    'settled.onlyAfter': '{document} tất toán {amount} của {invoice}, nhưng sau các chứng từ đứng trước trong lô này, {invoice} chỉ còn {owes} chưa tất toán.',
    'settled.nothing': '{document} tất toán {amount} của {invoice}, nhưng {invoice} không còn khoản nào chưa tất toán.',
    'settled.nothingAfter': '{document} tất toán {amount} của {invoice}, nhưng sau các chứng từ đứng trước trong lô này, {invoice} không còn khoản nào chưa tất toán.',
    'settled.cancelled': '{document} tất toán {invoice}, nhưng {invoice} đã bị hủy.',
    'settled.refund.only': '{document} hoàn {amount} của {invoice}, nhưng {invoice} chỉ còn {owes} chưa hoàn.',
    'settled.refund.onlyAfter': '{document} hoàn {amount} của {invoice}, nhưng sau các chứng từ đứng trước trong lô này, {invoice} chỉ còn {owes} chưa hoàn.',
    'settled.refund.nothing': '{document} hoàn {amount} của {invoice}, nhưng {invoice} không còn khoản nào chưa hoàn.',
    'settled.refund.nothingAfter': '{document} hoàn {amount} của {invoice}, nhưng sau các chứng từ đứng trước trong lô này, {invoice} không còn khoản nào chưa hoàn.',
    'settled.tie.only': '{document} gắn {amount} của {invoice}, nhưng {invoice} chỉ còn {owes} chưa gắn.',
    'settled.tie.nothing': '{document} gắn {amount} của {invoice}, nhưng {invoice} không còn khoản nào chưa gắn.',
    'settled.tie.cancelled': '{document} gắn {invoice}, nhưng {invoice} đã bị hủy.',
    'settled.reject': 'Chưa có gì được duyệt. Hãy từ chối yêu cầu này.',
    'settled.rejectBatch': 'Chưa có gì được duyệt. Hãy từ chối lô này.',
    'settled.again': 'Sau đó {name} được lập lại với số tiền không quá {owes}.',
    'settled.part': 'Sau đó {name} được lập lại, trong đó phần của {invoice} không quá {owes}.',
    'settled.without': 'Sau đó {name} được lập lại, không có {invoice}.',
    'settled.discard': 'Sau đó {name} được bỏ.',
    'settled.rest': 'Các chứng từ còn lại của lô được gửi duyệt lại.',
    'batch.unbalancedDocs':
      '{count} chứng từ không cân khi ghi sổ. Sổ cái sẽ từ chối chúng. Hãy từ chối lô và yêu cầu agent sửa.',
    'batch.docList': 'Chứng từ theo thứ tự ghi sổ',
    'batch.col.position': '#',
    'batch.col.document': 'Chứng từ',
    'batch.col.hash': 'Mã băm nội dung',
    'batch.col.posted': 'Đã ghi sổ',
    'batch.open': 'Xem nội dung',
    'batch.close': 'Ẩn nội dung',
    'batch.expandAll': 'Xem tất cả',
    'batch.collapseAll': 'Ẩn tất cả',
    'batch.noSnapshot': 'Không có nội dung lưu trữ cho chứng từ này.',

    'doc.unbalanced': 'Chứng từ này không cân: Nợ {debit}, Có {credit}.',
    // Task dw2 v2 (issue 245): a discounted batch item's lines.
    'doc.linesInBatch':
      'Không hiển thị các dòng bút toán của chứng từ này ở đây: nếu chỉ tính từ chứng từ thì thiếu phần chiết khấu. Số ghi sổ, đã gồm chiết khấu, nằm trong các dòng đã ký của lô ở mục “{posts}”.',
    'doc.unbalancedShort': 'Không cân',
    'doc.cancel': 'HỦY: phê duyệt sẽ ghi bút toán đảo cho mọi dòng dưới đây.',
    'doc.post': 'Phê duyệt sẽ ghi sổ chứng từ nháp này đúng như hiển thị.',
    'doc.lines': 'Dòng sổ cái',
    'doc.linesIn': 'Dòng sổ cái (số tiền theo {currency})',
    // Task ac1 (issue 253): a line's own discount, in its row.
    'doc.lineDiscount.off': 'Chiết khấu {how}',
    'doc.lineDiscount.each': '{amount} trên mỗi đơn vị',
    'doc.lineDiscount.net': 'Sau chiết khấu',
    'doc.items': 'Hàng hóa, dịch vụ',
    'doc.taxes': 'Thuế',
    'doc.references': 'Thanh toán cho',
    'doc.col.account': 'Tài khoản',
    'doc.col.party': 'Đối tượng',
    'doc.col.debit': 'Nợ',
    'doc.col.credit': 'Có',
    'doc.col.currency': 'Tiền tệ',
    'doc.col.foreign': 'Nguyên tệ',
    'doc.col.rate': 'Tỷ giá',
    'doc.col.item': 'Mặt hàng',
    'doc.col.quantity': 'SL',
    'doc.col.rate2': 'Đơn giá',
    'doc.col.amount': 'Thành tiền',
    'doc.col.tax': 'Thuế',
    'doc.col.taxRate': 'Thuế suất %',
    'doc.col.stated': 'Theo hóa đơn',
    'doc.col.type': 'Loại',
    'doc.col.name': 'Số',
    'doc.total': 'Tổng',
    'line.exchangeDifference': 'chênh lệch tỷ giá',
    'line.fxAdjustment': 'điều chỉnh tỷ giá',
    'line.loyaltyPoints': 'điểm thưởng đã đổi: {count}',
    'line.loyaltyPointsBack': 'điểm thưởng hoàn lại: {count}',
    'pointsBack.title': 'Điểm thưởng',
    'pointsBack.count.other': '{shown} điểm',
    'pointsBack.gives':
      'Hoàn lại {money}. Phần còn lại, {value}, đã được trả bằng điểm, nên hoàn lại {points}.',
    'pointsBack.givesOnly':
      'Toàn bộ {value} đã được trả bằng điểm, nên hoàn lại {points} và không hoàn tiền.',
    'pointsBack.givesNone':
      'Hoàn lại {money}. Phần còn lại, {value}, đã được trả bằng điểm nhưng không có điểm nào được hoàn lại: chỉ hoàn lại điểm nguyên, và phần này chưa đủ một điểm. Nếu còn hàng của {sale} sắp trả lại, hãy trả chung một lần.',
    'pointsBack.drafted':
      'Lúc lập nháp, phiếu này hoàn lại {money} và {points}. Số liệu đã được tính lại theo các lần trả hàng khác của {sale} tính đến nay.',
    'pointsBack.draftedInBatch':
      'Lúc lập nháp, phiếu này hoàn lại {money} và {points}. Số liệu đã được tính lại theo các lần trả hàng của {sale} trước phiếu này, kể cả trong lô này.',
    'pointsBack.now':
      'Số liệu đã thay đổi sau khi yêu cầu duyệt: nay phiếu này sẽ hoàn lại {money} và {points}. Phải yêu cầu duyệt lại thì mới ghi sổ được.',
    'pointsBack.asDrafted':
      'Đây là số liệu của bản nháp. Số liệu sẽ được tính lại khi yêu cầu duyệt.',
    'pointsBack.stays':
      'Toàn bộ hàng của {sale} đã được trả lại, nhưng {value} đã trả bằng điểm ({points}) không được hoàn lại: chiết khấu hoặc thuế trên một phiếu trả hàng đã bị thay đổi, nên giá trị hàng thấp hơn lúc bán.',
    'pointsBack.until': 'Ngày cuối cùng dùng được các điểm này: {date}.',
    'pointsBack.expired':
      'Các điểm này đã hết hạn. Ngày cuối cùng dùng được là {date}.',
    'pointsBack.noExpiry': 'Các điểm này không hết hạn.',
    'pointsBack.worthToday':
      'Các điểm này trị giá {value} trên {sale}. Trong {program}, chương trình hiện nay của khách hàng, chúng trị giá {worth}.',
    'pointsBack.use.none':
      'Khách hàng hiện không tham gia chương trình khách hàng thân thiết nào, nên chưa dùng được các điểm này cho đến khi tham gia một chương trình.',
    'pointsBack.use.off':
      '{program} đang tắt, nên khách hàng không dùng được các điểm này. Hãy bật lại chương trình hoặc chuyển khách hàng sang chương trình khác.',
    'pointsBack.use.ended':
      '{program} đã kết thúc, nên khách hàng không dùng được các điểm này. Hãy gia hạn chương trình hoặc chuyển khách hàng sang chương trình khác.',
    'pointsBack.use.usedUp':
      '{program} đã hết số lần sử dụng, nên khách hàng không dùng được các điểm này. Hãy tăng giới hạn hoặc chuyển khách hàng sang chương trình khác.',
    'pointsSpent.title': 'Điểm thưởng đã dùng',
    'pointsSpent.cancel':
      'Khách hàng đã dùng điểm được tặng từ {sale}. Khi hủy hóa đơn này, không còn hóa đơn nào tặng số điểm sau:',
    'pointsSpent.cancelDone':
      'Khách hàng đã dùng điểm được tặng từ {sale} trước khi hóa đơn này bị hủy. Nay không còn hóa đơn nào tặng số điểm sau:',
    'pointsSpent.return':
      'Khách hàng đã dùng điểm được tặng từ {sale}. Khi hàng này được trả lại, không còn hóa đơn nào tặng số điểm sau:',
    'pointsSpent.returnDone':
      'Khách hàng đã dùng điểm được tặng từ {sale} trước khi hàng này được trả lại. Nay không còn hóa đơn nào tặng số điểm sau:',
    'pointsSpent.used': '{points} đã dùng cho {sale}.',
    'pointsSpent.usedWorth': '{points} đã dùng cho {sale}, trị giá {value}.',
    'pointsSpent.inBatch':
      'Lô được xét theo thứ tự ghi sổ, từ trên xuống: sau số điểm mà các chứng từ phía trên chứng từ này tặng, dùng hoặc lấy lại.',
    'pointsSpent.stays':
      'Các hóa đơn đó không thay đổi, và số điểm này không bị trừ vào điểm khách hàng được tặng sau này.',
    'pointsBack.cancel':
      'Việc hủy sẽ lấy lại {points} mà lần trả hàng này đã hoàn cho khách hàng.',
    'partial.writeoff':
      'Khoản xóa nợ hoặc thuế thanh toán không được liệt kê trong các dòng này.',
    'partial.discount': 'Chiết khấu không được liệt kê trong các dòng này.',
    // Issue 245 round 2 (task dw2): the Amounts box.
    'amounts.title': 'Số tiền',
    'amounts.lines': 'Tiền hàng, trước chiết khấu',
    'amounts.discountBefore': 'Chiết khấu trên cả hóa đơn, trước thuế',
    'amounts.discountBeforePercent':
      'Chiết khấu trên cả hóa đơn, trước thuế ({percent}%)',
    'amounts.discountAfter': 'Chiết khấu trên cả hóa đơn, sau thuế',
    'amounts.discountsLines': 'Chiết khấu trên dòng hàng, trước thuế',
    'amounts.discountsBothPercent':
      'Chiết khấu trước thuế: trên dòng hàng và {percent}% trên cả hóa đơn',
    // Task ac1 (issue 253): a line's own discount, as entered.
    'amounts.lineDiscount': '{item}: chiết khấu',
    'amounts.lineDiscountEach': '{item}: chiết khấu trên mỗi đơn vị',
    'amounts.beforeTax': 'Cộng tiền trước thuế',
    'amounts.tax': 'Thuế',
    'amounts.total': 'Tổng cộng',
    // Task ac1 (issue 245): a payment with a write-off, named by its figures.
    'paymentMoney.received': 'thực thu {amount}',
    'paymentMoney.paid': 'thực chi {amount}',
    'paymentMoney.writtenOff': 'xóa nợ {amount}',
    'paymentMoney.settled': 'thanh toán nợ {amount}',
    'amounts.settled': 'Số nợ được thanh toán',
    'amounts.writtenOff': 'Xóa nợ',
    'amounts.received': 'Thực thu',
    'amounts.paidOut': 'Thực chi',
    'amounts.workedOut': 'Tính từ chính số liệu của chứng từ này.',
    'amounts.asEntered':
      'Chiết khấu theo số liệu nhập trên chứng từ. Khung này không tách ảnh hưởng của nó tới thuế và tổng cộng.',
    'amounts.uncheckedSigned':
      'Không thể đối chiếu cách tính này từ các số liệu hiển thị. Hãy kiểm tra các tổng ở trên và các dòng sổ cái đã ký trước khi quyết định.',
    'amounts.unchecked':
      'Không thể đối chiếu cách tính này từ các số liệu hiển thị. Hãy kiểm tra các tổng ở trên.',
    'settles.settled': 'Số tất toán',
    'partial.foreign': 'Các dòng ngoại tệ hiển thị theo tiền tệ của chứng từ.',

    'field.date': 'Ngày',
    'field.entryType': 'Loại bút toán',
    'entryType.ClosingEntry': 'Bút toán kết chuyển',
    'entryType.ExchangeRateRevaluation': 'Đánh giá lại tỷ giá',
    'entryType.DepreciationEntry': 'Bút toán khấu hao',
    'entryType.OpeningEntry': 'Bút toán đầu kỳ',
    'entryType.WriteOffEntry': 'Bút toán xóa sổ',
    'entryType.ExciseEntry': 'Bút toán thuế tiêu thụ đặc biệt',
    'entryType.ContraEntry': 'Bút toán bù trừ',
    'entryType.CreditNote': 'Bút toán điều chỉnh giảm',
    'entryType.DebitNote': 'Bút toán điều chỉnh tăng',
    'entryType.CreditCardEntry': 'Bút toán thẻ tín dụng',
    'entryType.CashEntry': 'Bút toán tiền mặt',
    'entryType.BankEntry': 'Bút toán ngân hàng',
    'entryType.JournalEntry': 'Bút toán chung',
    'batch.closesWayOutLinked': 'Hãy từ chối lô này cùng {others}, rồi agent của bạn sẽ bỏ các bản nháp kết chuyển của năm, kể cả bản nháp ngày đầu năm sau, và lập lại bút toán kết chuyển.',
    'vatReturn.refused.notVnd': 'Tờ khai thuế GTGT 01/GTGT lập bằng VND, còn công ty này ghi sổ bằng {currency}. Pacioli chưa lập tờ khai từ sổ sách bằng {currency}: việc này cần số tiền của từng chứng từ bằng VND.',
    'einv.noSymbol.seriesSince': 'Chưa phát hành: khi được duyệt, chưa nhập ký hiệu hóa đơn điện tử, nên không có ký hiệu ({rule}). Việc nhập ký hiệu sau đó không thay đổi chứng từ này: nó đã được duyệt khi chưa có ký hiệu, nên không thể phát hành.',
    'distChecks.wages.noCodeLinked': 'Chưa khai mã bảng lương cho {party}, nên Pacioli không biết được người này có được trả lương trong năm {year} hay không. Nếu người này làm việc trong doanh nghiệp, hãy khai mã bảng lương của họ trên {card}.',
    'distChecks.proportion.others': 'Các khoản chia',
    'cardClearing.payout.waiting': 'Đang chờ duyệt.',
    'cardClearing.payout.approved': 'Đã duyệt: hãy ghi sổ từ trang của chứng từ.',
    'cardClearing.refused.aboveClearingDraftedFlat': 'Khoản tiền về {gross} ngày {date} lớn hơn số {account} còn có thể chuyển: {available}. Số dư là {balance}, và {drafted} đã được lập nháp thành các khoản tiền về. Không thể chuyển ra nhiều hơn số đã thu; hoàn tiền (chargeback) hay tiền giữ lại là một bút toán riêng. Không có gì được lập nháp.',
    'cardClearing.refused.aboveClearingFlat': 'Khoản tiền về {gross} ngày {date} lớn hơn số dư của {account}: {balance}. Không thể chuyển ra nhiều hơn số đã thu; hoàn tiền (chargeback) hay tiền giữ lại là một bút toán riêng. Không có gì được lập nháp.',
    'cardClearing.payout.doneNoFees': 'Đã lập nháp khoản tiền về {name} ngày {date}: {gross} trừ khỏi {account}, {net} vào {bank}.',
    'cardClearing.settings.saveOn': 'Lưu cài đặt tài khoản trung gian thẻ',
    'scheduleC.refused.notUs': 'Schedule C dành cho cá nhân kinh doanh và LLC một thành viên tại Hoa Kỳ; công ty này không ở Hoa Kỳ.',
    'settings.orgType.sElectionHeld': 'Lựa chọn công ty S đã được đặt từ {date}. Để bắt đầu từ năm nay, hãy chọn {c} để hủy, rồi chọn {s} từ năm nay.',
    'payrollTaxes.note.f940_deposit_to_earlier_year': '{amount} nộp ngày {date} đã được trừ trước cho FUTA năm {year} (FUTA được trừ cho năm cũ nhất trước, và năm {year} vẫn còn nợ), không phải cho quý này. Nếu khoản của năm {year} đã được nộp bằng cách khác, hãy ghi khoản nộp đó vào FUTA phải trả, theo ngày đã nộp.',
    'payrollTaxes.f940Year.outside': 'Nếu khoản của năm {year} đã nộp ngoài tài khoản FUTA phải trả, hãy ghi khoản nộp đó vào FUTA phải trả, và dòng 13 ở đây sẽ tăng thêm đúng số đó.',
    'payrollTaxes.f940Year.rest': 'FUTA được trừ cho năm cũ nhất trước, nên {rest} trong các khoản nộp từ {from} đã dùng cho năm {year} vượt quá số các quý của năm {thisYear} phải nộp, và dòng 13 ở đây thấp hơn đúng bằng số đó.',
    'payrollTaxes.f940Year.tookRest': 'FUTA được trừ cho năm cũ nhất trước, nên {took} trong các khoản nộp từ {from} đã dùng cho năm {year} trước năm nay, và thêm {rest} đã dùng cho năm {year} vượt quá số các quý của năm {thisYear} phải nộp; tổng cộng dòng 13 ở đây thấp hơn {total}.',
    'payrollTaxes.f940Year.took': 'FUTA được trừ cho năm cũ nhất trước, nên {took} trong các khoản nộp từ {from} đã dùng cho năm {year} trước năm nay, và dòng 13 ở đây thấp hơn đúng bằng số đó.',
    'payrollTaxes.f940Year.formPaid': 'Form 940 năm {year} là {form} (lớn hơn số ghi vào FUTA phải trả năm {year} là {shortfall}: phần giảm tín dụng sổ sách chưa trích), và {paid} trong số đó đã được nộp đúng hạn ({due}).',
    'payrollTaxes.f940Year.form': 'Form 940 năm {year} là {form} (lớn hơn số ghi vào FUTA phải trả năm {year} là {shortfall}: phần giảm tín dụng sổ sách chưa trích).',
    'field.referenceNumber': 'Số tham chiếu',
    'field.referenceDate': 'Ngày tham chiếu',
    'field.remark': 'Diễn giải',
    'field.revaluationBasis': 'Cơ sở đánh giá lại',
    'field.paymentType': 'Loại thanh toán',
    'field.party': 'Đối tượng',
    'field.paymentMethod': 'Phương thức',
    'field.amount': 'Số tiền',
    'field.cashAccount': 'Tài khoản tiền',
    'field.partyAccount': 'Tài khoản đối tượng',
    'field.outstandingAmount': 'Còn phải thanh toán',
    'field.outstandingIn': 'Còn phải thanh toán ({currency})',
    'field.currency': 'Tiền tệ',
    'field.exchangeRate': 'Tỷ giá',
    // Issue 276: a rate for đồng, as the bank prints it (lib/bankRate).
    'rate.dongFor': '{rate} đồng cho 1 {currency}',
    'rate.for': '{rate} {books} cho 1 {currency}',
    // Issue 318: an approval's lines in another currency.
    'foreignLines.title': 'Số tiền bằng loại tiền khác',
    'foreignLines.titleCancel':
      'Số tiền bằng loại tiền khác, như bút toán đã ghi',
    'foreignLines.line': '{account}: {amount}, tỷ giá {rate}, thành {worked}.',
    'foreignLines.noRate':
      '{account}: {amount}, nhập là {entered}; không có tỷ giá.',
    'foreignLines.will': 'Sẽ ghi sổ {posted}.',
    'foreignLines.posted': 'Đã ghi sổ {posted}.',
    'foreignLines.would': 'Nếu được ghi sổ thì là {posted}.',
    'foreignLines.gain': 'Lãi tỷ giá trong bút toán này: {amount}.',
    'foreignLines.loss': 'Lỗ tỷ giá trong bút toán này: {amount}.',
    'foreignLines.rounding': 'Chênh lệch làm tròn trong bút toán này: {amount}.',
    'foreignLines.why':
      'Số tiền ra khỏi tài khoản bằng loại tiền khác, hoặc trả một khoản nợ hay hóa đơn bằng loại tiền khác, được ghi theo tỷ giá đang có trên sổ của bạn.',
    'foreignLines.more': 'và {n} dòng nữa',
    'field.referenceId': 'Mã tham chiếu',
    'field.clearanceDate': 'Ngày thanh toán',
    'field.writeoff': 'Xóa nợ',
    'field.returnAgainst': 'Trả lại cho',
    'field.returnReason': 'Lý do',
    'field.netTotal': 'Cộng tiền hàng',
    'field.grandTotal': 'Tổng cộng',
    'field.baseGrandTotal': 'Tổng cộng (tiền công ty)',

    'single.title': 'Yêu cầu {id}',
    'single.hash': 'Mã băm nội dung',
    'single.integrityOk': 'Đã kiểm tra: nội dung dưới đây khớp mã băm',
    'single.integrityBad':
      'LỖI: nội dung không khớp mã băm; yêu cầu này đã bị sửa ngoài Pacioli. Không phê duyệt.',
    'single.current': 'Chứng từ hiện tại',
    'single.currentSame': 'Không đổi từ khi yêu cầu ({status})',
    'single.currentChanged':
      'ĐÃ THAY ĐỔI sau yêu cầu ({status}); phê duyệt sẽ bị từ chối',
    'single.currentNotCovered':
      'Yêu cầu không còn áp dụng cho chứng từ ({status}); cần yêu cầu duyệt lại',
    'single.currentMissing': 'Chứng từ không còn tồn tại',

    'decide.title': 'Quyết định của bạn',
    'decide.approve': 'Phê duyệt',
    'decide.reject': 'Từ chối',
    'decide.reason': 'Lý do (bắt buộc, lưu cùng quyết định)',
    'decide.asLabel': 'Quyết định với tư cách',
    'decide.asHuman': 'Người',
    'decide.signedInName': 'đăng nhập với tên {name}',
    'decide.nameLooksLikeId':
      '“{name}” trông giống mã của agent hoặc Delegate, nhưng quyết định này ghi nhận một Người tên “{name}”. Nếu quyết định thay người khác, hãy chọn Delegate.',
    'decide.asDelegate': 'Người được ủy quyền (Delegate)',
    'decide.delegateId': 'Mã người được ủy quyền',
    'decide.delegateIdHelp':
      'Ai quyết định, ví dụ pacioli-lead. Được ghi làm mã người phê duyệt.',
    'decide.authority': 'Theo ủy quyền của ai',
    'decide.authorityHelp':
      'Được ghi ở đầu lý do, ví dụ “ủy quyền thường trực của người dùng ngày 2026-11-26”.',
    'decide.needDelegateId': 'Hãy nhập mã người được ủy quyền.',
    'decide.needAuthority':
      'Hãy nêu người được ủy quyền quyết định theo ủy quyền của ai.',
    'decide.confirmAs': 'Với tư cách {label}',
    'approverKind.human': 'Người',
    'approverKind.delegate': 'Delegate',
    'approverKind.system': 'Pacioli',
    'decision.label': '{kind}: {id}',
    'decide.needReason': 'Hãy nêu lý do.',
    'decide.needName':
      'Phiên đăng nhập không có tên để ghi nhận. Hãy đăng xuất và đăng nhập lại với tên của bạn, hoặc chọn Người được ủy quyền (Delegate).',
    'decide.incomplete':
      'Quyết định này còn thiếu thông tin bắt buộc. Hãy kiểm tra các ô ở trên.',
    'decide.blocked': 'Không thể phê duyệt vì:',
    // task os1: the stop of an approval's or a batch's page, 2+ reasons.
    'stop.titleSingle': 'Yêu cầu này chưa thể tiếp tục, vì những lý do sau:',
    'stop.titleBatch': 'Lô này chưa thể tiếp tục, vì những lý do sau:',
    // task os1 (S3-1): DecidePanel's line when the page's stop says why.
    'decide.blockedAbove': 'Không thể phê duyệt.',
    'decide.blockedAboveLink': 'Xem lý do ở đầu trang',
    'decide.confirmTitle': 'Xác nhận: {decision} {id}?',
    'decide.confirmBatch': '{documents}. Tổng Nợ {debit}, tổng Có {credit}.',
    'decide.confirmSingle': '{schemaName} {name}.',
    'decide.confirmReason': 'Lý do: {reason}',
    'decide.confirmApprove': 'Đồng ý, phê duyệt',
    'decide.confirmReject': 'Đồng ý, từ chối',
    'decide.cancel': 'Quay lại',
    'decide.sending': 'Đang gửi…',
    'decide.trying': 'Đang kiểm tra xem có ghi sổ được không. Nếu có hàng nghìn chứng từ, việc này có thể mất vài phút; hãy giữ trang này mở.',
    'decide.postRefused': 'Không ghi sổ được {document}: {reason} Chưa có gì được duyệt.',
    'decide.postRefusedAt': 'Không ghi sổ được {document}, chứng từ thứ {at} trong {of} của lô: {reason} Chưa có gì được duyệt.',
    'decide.mayWaitFor': 'Có thể phải chờ: {documents}.',
    'decide.postThatFirst': 'Hãy ghi sổ chứng từ đó trước rồi duyệt lại. Hoặc quay lại, từ chối và yêu cầu gửi lại chung một lô, theo thứ tự ghi sổ.',
    'decide.postOtherFirst': 'Nếu phải chờ một chứng từ khác, hãy ghi sổ chứng từ đó trước rồi duyệt lại. Nếu không, hãy quay lại và từ chối.',
    'decide.refusalReasonOnApprove': 'Lý do này là để từ chối. Hãy viết lý do duyệt.',
    'decide.wouldRefuse': 'Không ghi sổ được: {reason}',
    // Issue 328: a cancel, tried before it is approved.
    'decide.tryingCancel': 'Đang kiểm tra xem có hủy được không. Nếu có hàng nghìn chứng từ, việc này có thể mất vài phút; hãy giữ trang này mở.',
    'decide.cancelRefused': 'Không hủy được {document}: {reason} Chưa có gì được duyệt.',
    'decide.cancelDiscardFirst': 'Trước tiên, hãy yêu cầu agent bỏ từng bản nháp trong danh sách này: {documents}.',
    'decide.cancelCancelFirst': 'Trước tiên, hãy yêu cầu agent hủy từng chứng từ đã ghi sổ trong danh sách này: {documents}.',
    'decide.cancelLeaveWaiting': 'Hãy quay lại và để yêu cầu này chờ. Khi đã xử lý xong việc đó, hãy duyệt chính yêu cầu này.',
    'decide.keepIsFinal': 'Nếu cần xử lý việc khác trước, hãy để yêu cầu này chờ. Nếu chọn “Giữ chứng từ này”, không thể xin hủy chứng từ này lần nữa.',
    'decide.reading': 'Kết nối bị ngắt trước khi có câu trả lời. Đang đọc xem đã quyết định gì; việc này có thể mất vài phút.',
    'decide.noAnswer': 'Pacioli chưa trả lời, nên chưa biết {id} đã được quyết định hay chưa. Có thể vẫn đang xử lý. Hãy kiểm tra lại trước khi làm việc khác.',
    'decide.stillWaiting': 'Chưa có quyết định nào: {id} vẫn đang chờ. Bạn có thể gửi lại hoặc quay lại.',
    'decide.readDecision': 'Kiểm tra quyết định',
    'decide.recorded': 'Đã ghi nhận: {decision} bởi {who} ({kind}).',
    'decide.replayed': 'Yêu cầu này đã được quyết định; không có gì thay đổi.',
    'decide.refused': 'Máy chủ từ chối quyết định: {message}',
    'decide.already.title': 'Đã có quyết định',
    'decide.already.rejectedOnYou': 'Bạn đã từ chối ngày {date} lúc {when}, trên một màn hình khác. Quyết định là cuối cùng.',
    'decide.already.rejectedYou': 'Bạn đã từ chối lúc {when}, trên một màn hình khác. Quyết định là cuối cùng.',
    'decide.already.approvedOnYou': 'Bạn đã phê duyệt ngày {date} lúc {when}, trên một màn hình khác. Quyết định là cuối cùng.',
    'decide.already.approvedYou': 'Bạn đã phê duyệt lúc {when}, trên một màn hình khác. Quyết định là cuối cùng.',
    'decide.already.show': 'Xem quyết định',
    'decide.already.askAgent': 'Nếu cần xem xét lại chứng từ, hãy đề nghị agent gửi yêu cầu phê duyệt mới.',
    'decide.already.rejectedOn': 'Đã bị {name} từ chối ngày {date} lúc {when}, trên một màn hình khác. Quyết định là cuối cùng.',
    'decide.already.rejected': 'Đã bị {name} từ chối lúc {when}, trên một màn hình khác. Quyết định là cuối cùng.',
    'decide.already.approvedOn': 'Đã được {name} phê duyệt ngày {date} lúc {when}, trên một màn hình khác. Quyết định là cuối cùng.',
    'decide.already.approved': 'Đã được {name} phê duyệt lúc {when}, trên một màn hình khác. Quyết định là cuối cùng.',
    'decide.already': 'Đã quyết định; không thể quyết định lại ở đây.',
    'decide.notPending':
      'Yêu cầu đang ở trạng thái {status}; chỉ yêu cầu chờ duyệt mới quyết định được.',

    'review.documents': 'Chứng từ',
    'openingBeside.title':
      'Đã có một bút toán đầu kỳ khác',
    'openingBeside.stockTitle':
      'Hàng tồn kho đầu kỳ có thể bị tính hai lần',
    'openingBeside.others':
      'Ngoài bút toán này còn có: {entries}.',
    'openingBeside.posted':
      '{name} ngày {date} (đã ghi sổ)',
    'openingBeside.draft':
      '{name} ngày {date} (bản nháp)',
    'openingBeside.none':
      'Không có tài khoản nào nằm ở cả hai bút toán.',
    'openingBeside.both':
      'Có ở cả hai bút toán. Hãy kiểm tra để cùng một số dư không bị nhập hai lần:',
    'openingBeside.row':
      '{account}: ở đây {here}, ở {entry} {there}',
    'openingBeside.debit':
      '{amount} bên Nợ',
    'openingBeside.credit':
      '{amount} bên Có',
    'openingBeside.stockInBoth':
      '{entries} cũng có hàng tồn kho. Nếu là cùng số hàng đó thì sẽ bị tính hai lần.',
    'openingBeside.stockReceived':
      '{value} hàng tồn kho đã có trong số dư đầu kỳ và cũng đã được nhập kho theo từng mặt hàng ({receipts}), nên có thể bị tính hai lần.',
    'openingBeside.step':
      'Nếu là cùng một số dư, đừng phê duyệt: hãy yêu cầu người gửi sửa lại.',
    'review.memberAgreement.from':
      'Giao dịch bán này được tính là với thành viên theo thỏa thuận bằng văn bản của {party}, từ ngày {began}.',
    'review.memberAgreement.fromTo':
      'Giao dịch bán này được tính là với thành viên theo thỏa thuận bằng văn bản của {party}, từ ngày {began} đến ngày {ended}.',
    'review.memberAgreement.missing':
      'Chưa ghi nhận thỏa thuận bằng văn bản với {party} cho ngày {date}',
    'review.memberAgreement.missingIn':
      '{name}: chưa ghi nhận thỏa thuận bằng văn bản với {party} cho ngày {date}',
    'review.memberAgreement.nothing':
      'Chủ sổ đã ghi nhận là không có văn bản nào với {party} trong năm {year}, nên giao dịch này được tính là với bên ngoài',
    'review.memberAgreement.nothingFor':
      '{name}: chủ sổ đã ghi nhận là không có văn bản nào với {party} trong năm {year}, nên giao dịch này được tính là với bên ngoài',
    'review.memberAgreement.incomeFrom':
      'Thu nhập này được tính là từ giao dịch với thành viên theo thỏa thuận bằng văn bản của {party}, từ ngày {began}.',
    'review.memberAgreement.incomeFromTo':
      'Thu nhập này được tính là từ giao dịch với thành viên theo thỏa thuận bằng văn bản của {party}, từ ngày {began} đến ngày {ended}.',
    'review.memberAgreement.nobody':
      'Thu nhập này được đánh dấu là cho thành viên, nhưng bút toán không nêu tên thành viên nào',
    'review.memberAgreement.nobodyIn':
      '{name}: thu nhập được đánh dấu là cho thành viên, nhưng bút toán không nêu tên thành viên nào',
    'review.memberAgreement.nobodyThen':
      'Sau khi ghi sổ, chủ sổ nêu tên thành viên hoặc đánh dấu là với bên ngoài. Cho đến lúc đó, thu nhập của năm chưa thể tách.',
    'review.memberAgreement.several':
      'Thu nhập này được đánh dấu là cho thành viên, nhưng bút toán có nhiều đối tượng: {party}',
    'review.memberAgreement.severalIn':
      '{name}: thu nhập được đánh dấu là cho thành viên, nhưng bút toán có nhiều đối tượng: {party}',
    'review.memberAgreement.severalThen':
      'Không phải tất cả đều là thành viên có thỏa thuận bằng văn bản được ghi nhận cho ngày đó, nên Pacioli không biết phần nào của ai. Đừng phê duyệt như hiện tại: hãy yêu cầu agent lập một bút toán riêng cho từng đối tượng. Nếu đã ghi sổ, thu nhập của năm chưa thể tách cho đến khi bút toán được hủy và lập lại như vậy, hoặc chủ sổ đánh dấu là với bên ngoài.',
    'review.memberAgreement.returned':
      'Hóa đơn này điều chỉnh giảm {original} ngày {date} và được tính như giao dịch bán đó.',
    'review.memberAgreement.rule':
      'Giao dịch chỉ được tính là với thành viên khi có thỏa thuận bằng văn bản với thành viên đó (Luật Hợp tác xã, Điều 4).',
    'review.caNotOverThreshold.title':
      'Bên mua kê khai với giá trị không quá 10.000 SGD',
    'review.caNotOverThreshold.factOption':
      'Các dòng SRCA-S có tổng {value} SGD trước GST. Với giá trị này, chỉ dùng cơ chế bên mua kê khai khi bên bán chọn áp dụng cho khách hàng đó bất kể giá trị theo phương án IRAS cho phép, có thỏa thuận bằng văn bản được hai bên cùng thông báo cho Comptroller of GST của IRAS và đáp ứng các điều kiện hằng năm; nếu không, hàng hóa này chịu thuế suất tiêu chuẩn (SR).',
    'review.caNotOverThreshold.step':
      'Nếu không có thỏa thuận như vậy, hãy hỏi kế toán trước khi phê duyệt.',
    'review.posts': 'Bút toán ghi vào sổ cái',
    'review.verification': 'Xác minh',
    'review.verificationHint': 'Những gì gắn yêu cầu này với nội dung đã ký: mã băm, chữ ký và kiểm tra.',
    'review.showEveryLine': 'Hiện mọi dòng',
    'review.hideEveryLine': 'Ẩn mọi dòng',
    'review.showLines': 'Hiện các dòng',
    'review.hideLines': 'Ẩn các dòng',
    'decide.decidingAs': 'Quyết định với tư cách {name}',
    'decide.forSomeoneElse': 'Quyết định thay người khác?',
    'decide.forMyself': 'Quyết định với tư cách của tôi',
    'decide.quickLabel': 'Chạm chọn một lý do, hoặc tự viết',
    'decide.quick.checked': 'Đã đối chiếu với chứng từ gốc',
    'decide.quick.bank': 'Khớp với sao kê ngân hàng',
    'decide.quick.keep': 'Giữ chứng từ này: không nên hủy',
    'decide.needRejectReason': 'Hãy tự viết lý do từ chối.',
    'decide.approveCancel': 'Phê duyệt việc hủy',
    'decide.keepDocument': 'Giữ chứng từ này',
    'decide.confirmApproveCancel': 'Có, hủy chứng từ này',
    'decide.confirmKeep': 'Có, giữ chứng từ này',
    'after.approvedByYou': 'Bạn đã phê duyệt lúc {at}',
    'after.rejectedByYou': 'Bạn đã từ chối lúc {at}',
    'after.approvedBy': '{who} đã phê duyệt lúc {at}',
    'after.rejectedBy': '{who} đã từ chối lúc {at}',
    'after.agentNext': 'Agent của bạn sẽ ghi sổ tiếp',
    'after.agentCancelNext': 'Agent của bạn sẽ hủy tiếp',
    'after.postedOne': 'Đã ghi sổ',
    'after.cancelledOne': 'Đã hủy',
    'after.next': 'Tiếp theo: {what}',
    'after.caughtUp': 'Bạn đã xử lý hết',
    'settles.title': 'Khoản thanh toán này tất toán gì',
    'distChecks.title': 'Để chuyên viên thuế của bạn xem',
    'distChecks.intro': 'Được kiểm tra khi khoản chia lợi nhuận này được đề nghị duyệt. Chúng không chặn việc duyệt và không thuộc nội dung bạn ký: chuyên viên thuế của bạn sẽ đọc.',
    'distChecks.name.proportion': 'Theo tỷ lệ cổ phần',
    'distChecks.name.wages': 'Tiền lương của cổ đông',
    'distChecks.name.aaa': 'Tài khoản điều chỉnh lũy kế (AAA)',
    'distChecks.status.listed': 'Cần xem',
    'distChecks.status.clear': 'Ổn',
    'distChecks.status.unknown': 'Chưa xác định được',
    'distChecks.proportion.listed': 'Sau khoản này, các khoản chia trong năm tài chính {from} đến {to} không theo tỷ lệ cổ phần nắm giữ: có chênh lệch trên 1 điểm phần trăm. Công ty S chỉ có một loại cổ phần, nên các khoản chia phải theo tỷ lệ cổ phần.',
    'distChecks.proportion.clear': 'Sau khoản này, các khoản chia trong năm tài chính {from} đến {to} theo đúng tỷ lệ cổ phần nắm giữ, chênh lệch không quá 1 điểm phần trăm.',
    'distChecks.proportion.unattributed': '{amount} trong các khoản chia của năm nay không ghi cổ đông nào nên không được tính ở đây (chỉ vào dòng 16d của Schedule K). Ghi tên cổ đông trên bút toán thì khoản đó được tính.',
    'distChecks.proportion.distributions': 'Các khoản chia, gồm khoản này',
    'distChecks.proportion.ofDistributions': 'Tỷ lệ khoản chia',
    'distChecks.proportion.ofShares': 'Tỷ lệ cổ phần (theo số ngày nắm giữ)',
    'distChecks.proportion.difference': 'Chênh lệch',
    'distChecks.proportion.points': '{points} điểm %',
    'distChecks.wages.noPayroll': 'Không có tiền lương nào được trả trong năm {year}: sổ sách không có kỳ tính lương nào. Nếu {party} làm việc trong doanh nghiệp, một phần khoản này có thể phải coi là tiền lương.',
    'distChecks.wages.none': '{party} (mã bảng lương {code}) không được trả lương trong năm {year} (ô 1 của W-2). Nếu người này làm việc trong doanh nghiệp, một phần khoản này có thể phải coi là tiền lương.',
    'distChecks.wages.paid': '{party} (mã bảng lương {code}) được trả {wages} tiền lương trong năm {year} (ô 1 của W-2). Mức đó có hợp lý với công việc hay không do chuyên viên thuế của bạn đánh giá.',
    'distChecks.wages.unread': '{party} (mã bảng lương {code}): không đọc được tiền lương W-2 năm {year} của người này từ các kỳ tính lương.',
    'distChecks.wages.caution': 'Các khoản trả cho cổ đông làm việc với tư cách cán bộ quản lý phải được coi là tiền lương trong phạm vi tương xứng với công việc.',
    'distChecks.aaa.listed': 'AAA của năm tài chính từ {from} là {aaa} trước khoản này (tính đến nay trong năm); khoản này vượt quá {beyond}. Phần vượt lấy từ lợi nhuận tích lũy, nếu có (là cổ tức), hoặc làm giảm cơ sở cổ phần.',
    'distChecks.aaa.clear': 'AAA của năm tài chính từ {from} là {aaa} trước khoản này (tính đến nay trong năm) và {after} sau khoản này: khoản này không vượt quá.',
    'distChecks.aaa.noOpening': 'AAA đầu năm tài chính từ {from} chưa được khai, nên không xác định được khoản này có vượt AAA hay không. Chủ sở hữu khai số này trên thẻ công ty S trong Cài đặt.',
    'distChecks.aaa.unknown': 'Chưa thể xác định từ sổ sách liệu khoản này có vượt AAA của năm tài chính từ {from} hay không.',
    'distChecks.source.proportion': 'IRC §1361(b)(1)(D): một loại cổ phần',
    'distChecks.source.wages': 'Hướng dẫn Mẫu 1120-S, dòng 7',
    'distChecks.source.aaa': 'Mẫu 1120-S, Phụ lục M-2, cột (a)',
    'distChecks.sourceLabel': 'Căn cứ: {source}',
    'settles.now': 'Còn nợ hiện tại',
    'settles.this': 'Khoản thanh toán này',
    'settles.after': 'Còn nợ sau đó',
    'settles.over': 'Trả nhiều hơn số nợ {amount}',
    'settles.notOwed': 'chưa ghi sổ',
    'cancel.danger': 'Phê duyệt sẽ hủy {name}. Các bút toán của nó được đảo ngược và không dùng lại được.',
    'cancel.cancelled': 'Bị hủy',
    'cancel.replacement': 'Thay thế',
    'cancel.noReplacement': 'Yêu cầu này không gắn chứng từ thay thế nào.',
    'cancel.replacementGone': 'Chứng từ này không còn tồn tại.',
    'batch.actionTill': 'Phê duyệt sẽ ghi sổ mọi chứng từ dưới đây, đúng như đã ghi tại quầy.',
    'cancel.toCancel': 'Sẽ hủy',
    'cancel.kept': 'Giữ lại',
    'status.cancelled': 'Đã hủy',
    'action.cancelRequest': 'Yêu cầu hủy',
    'after.keptByYou': 'Bạn đã giữ hóa đơn lúc {at} (từ chối hủy)',
    'after.keptBy': '{who} đã giữ hóa đơn lúc {at} (từ chối hủy)',
    'after.agentConfirmNext': 'Agent của bạn sẽ xác nhận đơn hàng tiếp',
    'after.confirmedOne': 'Đã xác nhận',
    'after.nextCancel': 'Tiếp theo: hủy {what}',
    'settles.stillOwed': 'Vẫn còn nợ',
    'decide.needKeepReason': 'Hãy tự viết lý do giữ chứng từ này.',
    'decide.keepReasonOnApprove': 'Lý do này là để giữ chứng từ này.',
    'decision.title': 'Quyết định',
    'decision.approve': 'Đã phê duyệt',
    'decision.reject': 'Đã từ chối',
    'decision.by': '{decision} bởi {who} ({kind}) lúc {at}',
    'decision.reason': 'Lý do: {reason}',
    'decision.signatureValid': 'Chữ ký hợp lệ',
    'decision.signatureInvalid':
      'CHỮ KÝ KHÔNG HỢP LỆ: quyết định này không được đưa ra qua màn hình phê duyệt.',
    'decision.signatureUnknown': 'Chưa kiểm tra chữ ký',
    'decision.signatureEarlierKey':
      'Quyết định bằng một mã người duyệt trước đây, đã được thay: Pacioli không thể kiểm tra chữ ký này bằng mã hiện tại.',
    'decision.signatureNoKey':
      'Quyết định này không ghi mã người duyệt, và mã hiện tại không xác minh được: Pacioli không thể kiểm tra chữ ký này.',
    'decision.approveAgain':
      'Ở trạng thái này nó không được ghi sổ: hãy yêu cầu phê duyệt lại và phê duyệt yêu cầu mới.',
    'decision.approveAgainAgent':
      'Ở trạng thái này nó không được ghi sổ: hãy nhờ agent yêu cầu phê duyệt lại, rồi phê duyệt yêu cầu mới.',
    'decision.approveAgainTill':
      'Ở trạng thái này nó không được ghi sổ: hãy xin duyệt lại trên trang của ca, rồi phê duyệt lô mới. Ca của nó:',
    'decision.approveAgainNewer':
      'Ở trạng thái này nó không được ghi sổ: hãy yêu cầu phê duyệt lại, rồi phê duyệt {id} thay vào đó.',
    'decision.approveAgainAgentNewer':
      'Ở trạng thái này nó không được ghi sổ: hãy nhờ agent yêu cầu phê duyệt lại, rồi phê duyệt {id} thay vào đó.',
    'decision.approveAgainTillNewer':
      'Ở trạng thái này nó không được ghi sổ: hãy xin duyệt lại trên trang của ca, rồi phê duyệt {id} thay vào đó. Ca của nó:',
    'decision.posted': 'Ghi sổ lúc {at} bởi {by}',

    'block.integrity': 'lô không qua kiểm tra toàn vẹn',
    'block.invalid': 'bản ghi không hợp lệ',
    'block.notCurrent': 'có chứng từ đã thay đổi sau yêu cầu',
    'block.unbalancedDocs': 'có chứng từ không cân',
    'block.unbalancedDoc': 'chứng từ không cân',
    'block.snapshot': 'nội dung lưu trữ không khớp mã băm',
    'block.stale': 'chứng từ đã thay đổi sau yêu cầu',
    'block.pricingDrift':
      'giá hoặc phần đổi điểm thưởng đã thay đổi kể từ khi yêu cầu',
    'block.closingStale': 'bút toán kết chuyển cuối năm đã lỗi thời',
    'block.vatWrongSide': 'Một dòng dùng mẫu thuế của chiều ngược lại (xem phía trên).',
    'vatSide.sales': 'Thuế của dòng {line} là {tax}, mẫu dùng cho mua vào (thuế GTGT đầu vào, 1331). Hóa đơn bán ra dùng {takes}.',
    'vatSide.salesNoVat': 'Thuế của dòng {line} là {tax}, mẫu dùng cho mua vào. Hóa đơn bán ra dùng {takes}.',
    'vatSide.purchase': 'Thuế của dòng {line} là {tax}, mẫu dùng cho bán ra (thuế GTGT đầu ra, 33311). Hóa đơn mua vào dùng {takes}.',
    'vatSide.purchaseNoVat': 'Thuế của dòng {line} là {tax}, mẫu dùng cho bán ra. Hóa đơn mua vào dùng {takes}.',
    'vatSide.purchaseOwnVat': 'Thuế của dòng {line} là {tax}, ghi vào {account}, tài khoản thuế GTGT đầu ra. Khi đó tờ khai thuế GTGT sẽ không tính số thuế này vào chỉ tiêu [24]. Hãy dùng {takes}.',
    'vatSide.salesOwnVat': 'Thuế của dòng {line} là {tax}, ghi vào {account}, tài khoản thuế GTGT đầu vào. Khi đó tờ khai thuế GTGT sẽ không tính hóa đơn bán ra này. Hãy dùng {takes}.',
    'vatSide.purchaseOwnGst': 'Thuế của dòng {line} là {tax}, ghi vào {account}, tài khoản GST đầu ra. Khi đó tờ khai GST sẽ sai. Hãy dùng {takes}.',
    'vatSide.salesOwnGst': 'Thuế của dòng {line} là {tax}, ghi vào {account}, tài khoản GST đầu vào. Khi đó tờ khai GST sẽ sai. Hãy dùng {takes}.',
    'vatSide.purchaseCode': 'Thuế của dòng {line} là {tax}, mã dùng cho bán ra. Với hóa đơn mua vào, hãy dùng {takes}.',
    'vatSide.salesCode': 'Thuế của dòng {line} là {tax}, mã dùng cho mua vào. Với hóa đơn bán ra, hãy dùng {takes}.',
    'vatSide.purchaseOrder': 'Thuế của dòng {line} là {tax}, dùng cho hóa đơn bán ra, còn đây là đơn mua hàng. Hãy dùng {takes}.',
    'vatSide.salesOrder': 'Thuế của dòng {line} là {tax}, dùng cho hóa đơn mua vào, còn đây là đơn bán hàng. Hãy dùng {takes}.',
    'vatSide.oneOf': 'một trong các mẫu {list}',
    'vatSide.wayOutPick': 'Hãy từ chối, và agent của bạn sẽ lập lại với mẫu thuế đúng.',
    'vatSide.wayOutApprovedPick': 'Yêu cầu này được duyệt trước khi Pacioli kiểm tra chiều của mẫu thuế, nên không thể thực hiện tiếp. Hãy nhờ agent của bạn đổi dòng {line} sang mẫu đúng rồi gửi lại yêu cầu duyệt; khi đó yêu cầu này sẽ hiện “Đã thay đổi sau yêu cầu”.',
    'vatSide.wayOutTill': 'Hãy từ chối, và nhờ agent của bạn sửa thuế của {item}. Sau đó hủy bỏ lượt bán này tại quầy và nhập lại ở ca sau, giữ nguyên ngày, số tiền và cách thanh toán.',
    'vatSide.wayOutTillApproved': 'Yêu cầu này được duyệt trước khi Pacioli kiểm tra chiều của mẫu thuế, nên không thể ghi sổ.',
    'vatSide.customerReturn': 'Nếu đây là hóa đơn do khách hàng lập khi trả lại hàng, đừng ghi thành hóa đơn mua vào. Hãy lập hóa đơn điều chỉnh giảm cho hóa đơn bán. Nếu hóa đơn điện tử của lần bán đó do Pacioli phát hành, hãy hỏi kế toán trước, vì hóa đơn điều chỉnh giảm này sẽ phát hành thêm một hóa đơn điện tử.',
    'vatSide.wayOut': 'Hãy từ chối, và agent của bạn sẽ lập lại với {takes}.',
    'vatSide.wayOutApproved': 'Yêu cầu này được duyệt trước khi Pacioli kiểm tra chiều của mẫu thuế, nên không thể ghi sổ. Hãy nhờ agent của bạn đổi dòng {line} sang {takes} rồi gửi lại yêu cầu duyệt; khi đó yêu cầu này sẽ hiện “Đã thay đổi sau yêu cầu”.',
    'vatSide.cantPost': 'Không thể ghi sổ như hiện tại (xem phía trên).',

    // Read-only views (WP5)
    'nav.home': 'Tổng quan',
    'nav.approvals': 'Phê duyệt',
    'nav.trialBalance': 'Cân đối phát sinh',
    'nav.profitAndLoss': 'Kết quả kinh doanh',
    'nav.balanceSheet': 'Bảng cân đối',
    'nav.generalLedger': 'Sổ cái tổng hợp',
    'csv.download': 'Tải CSV',
    'csv.empty': 'Máy chủ không gửi CSV.',
    'pl.title': 'Báo cáo kết quả kinh doanh',
    'pl.account': 'Tài khoản',
    'pl.total': 'Tổng',
    'pl.compareTotal': 'Tổng kỳ so sánh',
    'pl.compareColumn': 'So sánh {label}',
    'pl.periodicity': 'Kỳ',
    'pl.periodicity.monthly': 'Theo tháng',
    'pl.periodicity.quarterly': 'Theo quý',
    'pl.periodicity.yearly': 'Theo năm',
    'pl.compare': 'So sánh với',
    'pl.compare.none': 'Không so sánh',
    'pl.compare.previousPeriod': 'Kỳ trước',
    'pl.compare.previousYear': 'Năm trước',
    'pl.compareRange': 'Kỳ so sánh: {from} đến {to}.',
    'cmp.firstYearBefore': 'Năm trước là năm tài chính đầu tiên, {start} – {end}: {length}, không phải 12 tháng, nên hai cột bao gồm những khoảng thời gian dài ngắn khác nhau.',
    'cmp.noEarlierYear': 'Sổ sách này không có năm nào trước đó để so sánh.',
    'cmp.monthsAndDays': '{months} {days}',
    'cmp.months.other': '{count} tháng',
    'cmp.days.other': '{count} ngày',
    'pl.range': '{from} đến {to}',
    'pl.compareGroup': 'So sánh: {from} đến {to}',
    'pl.totalIncome': 'Tổng doanh thu',
    'pl.totalExpense': 'Tổng chi phí',
    'pl.netProfit': 'Lợi nhuận thuần',
    'bs.title': 'Bảng cân đối kế toán',
    'bs.date': 'Tại ngày',
    'bs.compare': 'So sánh với',
    'bs.compare.none': 'Không so sánh',
    'bs.compare.previousPeriodEnd': 'Cuối kỳ trước',
    'bs.compare.sameDateLastYear': 'Cùng ngày năm trước',
    'bs.compare.date': 'Một ngày…',
    'bs.compareDate': 'Ngày so sánh',
    'bs.equityOut.title': 'Vốn bị tính ngoài vốn chủ sở hữu tại ngày này: {count}',
    'bs.equityOut.underLiabilities': 'trong Nợ phải trả',
    'bs.equityOut.underAssets': 'trong Tài sản',
    'bs.equityOut.countDebt': 'là nợ',
    'bs.equityOut.countAssets': 'trừ vào tài sản',
    'bs.equityOut.countBoth': 'là nợ hoặc trừ vào tài sản',
    'bs.equityOut.way': 'Theo tên gọi, đây là vốn chủ sở hữu, nhưng bảng này tính chúng {counting}. Không có bút toán nào sai. Kế toán chuyển từng số dư bằng một bút toán sang tài khoản vốn chủ sở hữu; trợ lý có thể soạn sẵn để duyệt. Sau đó có thể ngừng dùng tài khoản cũ.',
    'bs.equityOut.wayNoGroupOwner': 'Theo tên gọi, đây là vốn chủ sở hữu, nhưng bảng này tính chúng {counting}. Hệ thống tài khoản chưa có nhóm Vốn chủ sở hữu để chuyển sang: hãy thêm nhóm này trước, sau đó kế toán chuyển từng số dư bằng một bút toán.',
    'bs.equityOut.wayNoGroupApprover': 'Theo tên gọi, đây là vốn chủ sở hữu, nhưng bảng này tính chúng {counting}. Hệ thống tài khoản chưa có nhóm Vốn chủ sở hữu để chuyển sang: chủ sở hữu thêm nhóm này trước, sau đó kế toán chuyển từng số dư bằng một bút toán.',
    'bs.equityOut.addButton': 'Thêm nhóm Vốn chủ sở hữu…',
    'bs.equityOut.reason': 'Thêm nhóm Vốn chủ sở hữu từ Bảng cân đối kế toán',
    'bs.equityOut.added': 'Đã thêm nhóm Vốn chủ sở hữu {group}. Không có gì được chuyển.',
    'bs.equityOut.alreadyThere': 'Nhóm Vốn chủ sở hữu đã có sẵn.',
    'bs.equityOut.movedSince': '{account} bị tính ngoài vốn chủ sở hữu tại ngày này ({balance}); số dư đã được chuyển sau đó.',
    'bs.equityOut.dialogTitle': 'Thêm nhóm Vốn chủ sở hữu',
    'bs.equityOut.dialogWhat': 'Thao tác này thêm vào hệ thống tài khoản, không hoàn tác được:',
    'bs.equityOut.dialogNothingMoves': 'Không có gì được chuyển hay ghi sổ. Các tài khoản hiện có vẫn giữ nguyên chỗ.',
    'bs.equityOut.dialogNext': 'Tiếp theo, kế toán chuyển từng số dư bằng một bút toán sang một trong các tài khoản này.',
    'bs.equityOut.addSend': 'Thêm nhóm Vốn chủ sở hữu',
    'bs.balanced':
      'Cân đối: tài sản {assets} = nợ phải trả và vốn chủ sở hữu {both}.',
    'bs.unbalanced':
      'Không cân đối: tài sản {assets}, nợ phải trả và vốn chủ sở hữu {both}.',
    'bs.compareUnbalanced': 'Kỳ so sánh tại ngày {date} không cân đối.',
    'bs.asAt': 'Tại ngày {date}, kỳ từ {start}.',
    'bs.compareAsAt': 'so với ngày {date}',
    'bs.balance': 'Số dư tại {date}',
    'bs.asset': 'Tài sản',
    'bs.liability': 'Nợ phải trả',
    'bs.equity': 'Vốn chủ sở hữu',
    'bs.totalAsset': 'Tổng tài sản',
    'bs.totalLiability': 'Tổng nợ phải trả',
    'bs.totalEquity': 'Tổng vốn chủ sở hữu',
    'bs.totalLiabilityAndEquity': 'Tổng nợ phải trả và vốn chủ sở hữu',
    'bs.profitBroughtForward': 'Lợi nhuận kỳ trước chuyển sang',
    'bs.profitForPeriod': 'Lợi nhuận trong kỳ',
    'chart.empty': 'Năm nay chưa có gì được ghi sổ.',
    'chart.emptyNext':
      'Hãy nhờ agent ghi lại hóa đơn bán và hóa đơn mua của bạn; chúng hiện ở đây sau khi bạn duyệt.',
    'chart.emptyLink': 'Mở Phê duyệt',
    'chart.range':
      'Từ {from} đến {to}, đơn vị {currency}. Lấy từ báo cáo kết quả kinh doanh và sổ các tài khoản ngân hàng.',
    'chart.range.owner': 'Từ {from} đến {to}, đơn vị {currency}. Lấy từ sổ của bạn.',
    'chart.notStarted': 'Năm tài chính chưa bắt đầu.',
    'chart.incomeExpense': 'Doanh thu và chi phí theo tháng',
    'chart.legend': 'Chú giải',
    'chart.income': 'Doanh thu',
    'chart.expense': 'Chi phí',
    'chart.expenseHatched': 'Chi phí (gạch chéo)',
    'chart.figures': 'Xem số liệu',
    'chart.month': 'Tháng',
    'chart.netByMonth': 'Lợi nhuận theo tháng',
    'chart.netHint': 'Trên đường gốc: lãi. Dưới đường gốc, màu đỏ: lỗ.',
    'chart.net': 'Lợi nhuận',
    'chart.cashByMonth': 'Tiền gửi ngân hàng cuối mỗi tháng',
    'chart.cashHint':
      'Cộng các tài khoản ngân hàng ở trên, theo đồng tiền của công ty.',
    'chart.noBank': 'Chưa có tài khoản ngân hàng nào được dùng.',
    'chart.bankFailed': 'Không đọc được các tài khoản ngân hàng (xem ở trên).',
    'chart.cash': 'Tiền',
    'chart.monthEnd': 'Cuối tháng',
    'chart.total': 'Tổng',
    'gl.title': 'Sổ cái tổng hợp',
    'gl.documentType': 'Loại chứng từ',
    'gl.anyType': 'Tất cả',
    'gl.document': 'Chứng từ',
    'gl.emptyFiltered': 'Không có bút toán nào từ {from} đến {to} khớp với bộ lọc',
    'gl.emptyFilteredHelp': 'Hãy xóa bộ lọc, hoặc chọn kỳ khác.',
    'gl.clear': 'Xóa bộ lọc',
    'gl.opening': 'Số dư đầu kỳ',
    'gl.closing': 'Số dư cuối kỳ',
    'gl.totals': 'Phát sinh trong kỳ',
    'gl.debitCredit': 'Nợ {debit}, Có {credit}',
    'gl.broughtForward': 'Số dư mang sang',
    'gl.carriedForward': 'Số dư chuyển sang',
    'gl.previous': 'Trang trước',
    'gl.next': 'Trang sau',
    'gl.shown': 'Dòng {first} đến {last} trên {count}',
    'filters.toggle': 'Bộ lọc',
    // Task ls1 (issue 148): the lists' search box.
    'search.approvals.label': 'Số chứng từ, đối tượng hoặc yêu cầu',
    'search.quotes.label': 'Số báo giá hoặc khách hàng',
    'search.orders.label': 'Số đơn hàng, khách hàng hoặc nhà cung cấp',
    'search.empty': 'Không có kết quả nào khớp với “{text}”.',
    'search.emptyHelp':
      'Thử nhập một phần tên hoặc số. Không phân biệt chữ hoa và dấu.',
    'search.clear': 'Xóa tìm kiếm',
    'filters.set.other': 'Đã đặt {count} bộ lọc',
    'pager.label': 'Phân trang',
    'pager.range': '{first}–{last} trên {total}',
    'pager.shown': 'Hiển thị {first}–{last}',
    'state.loaded': 'Đã tải xong',
    'state.notLoaded': 'Không tải được',
    'state.failed': 'Không tải được. Không có gì bị thay đổi.',
    'report.emptyPeriod': 'Không có gì được ghi sổ từ {from} đến {to}',
    'report.emptyPeriodHelp': 'Hãy chọn kỳ khác.',
    'pl.emptyPeriod': 'Không có doanh thu hay chi phí từ {from} đến {to}',
    'gl.count.other': '{count} dòng',
    'gl.balanceHint': 'Chọn một tài khoản hoặc một nhóm tài khoản để xem số dư lũy kế.',
    'ledger.toTrialBalance': 'Mở bảng cân đối phát sinh',
    'gl.accountUnknown':
      'Không có tài khoản nào tên hoặc số hiệu {account}: hãy chọn trong danh sách hoặc nhập số hiệu.',
    'budgets.totalsFor': 'Tổng cộng cho {range}.',
    'projects.unknown': 'Không có dự án nào tên này: hãy bỏ nó, hoặc thêm dự án khác.',
    'settingsRow.change': 'Thay đổi',
    'settingsRow.changeLabel': 'Thay đổi {label}',
    'settingsRow.save': 'Lưu',
    'settingsRow.cancel': 'Hủy',
    'settingsRow.saved': 'Đã lưu.',
    'settingsRow.notSaved': 'Chưa lưu',
    'settingsRow.busy': 'Hãy lưu hoặc hủy thay đổi này trước.',
    'settingsRow.agent': 'Do agent của bạn đặt',
    'settingsRow.fixed': 'Cố định',
    'settingsRow.open': 'Mở',
    'settingsRow.openLabel': 'Mở {label}',
    // task set3 (issue 142): Settings' groups and the agent's read-only rows.
    'settings.second.short':
      'Có bắt buộc người khác duyệt bản nháp được tạo trong trang phê duyệt hay không.',
    'settings.second.same':
      'Đây đã là thiết lập hiện tại: hãy chọn lựa chọn kia, hoặc Hủy.',
    'settings.second.onChoice': 'Bật: người khác phải duyệt',
    'settings.second.offChoice': 'Tắt: người tạo bản nháp có thể tự duyệt',
    'settings.threshold.short':
      'Đơn mua hàng vượt mức này phải chờ một người duyệt.',
    'settings.threshold.noneChoice':
      'Không: không đơn mua hàng nào cần phê duyệt',
    'settings.threshold.aboveChoice': 'Trên một số tiền',
    'settings.threshold.zeroHelpRow':
      '0 nghĩa là mọi đơn mua hàng có tổng tiền dương đều cần phê duyệt.',
    'settings.threshold.same':
      'Đây đã là thiết lập hiện tại: hãy đổi, hoặc Hủy.',
    'settings.zone.short':
      'Giờ trên các trang này được hiển thị theo múi giờ này.',
    'settings.orgType.short':
      'Loại hình quyết định hệ thống tài khoản và báo cáo của công ty.',
    'settings.orgType.short.owner': 'Loại hình quyết định sổ, biểu mẫu và thuế của bạn.',
    'settings.household.what':
      'Quyết định sổ sách Pacioli lập cho hộ kinh doanh.',
    'settings.household.value': '{status}, từ {date}',
    'settings.household.unset': 'Chưa đặt',
    'settings.cit.title': 'Lựa chọn cho tờ khai quyết toán TNDN',
    'settings.cit.what':
      'Lưu ở trang tờ khai TNDN: các tài khoản bị loại trừ hoặc khống chế, và thuế suất từng năm.',
    'settings.cit.open': 'Tờ khai TNDN',
    'settings.cit.rate': '{year}: thuế suất {rate}%',
    'settings.who.title': 'Ai phê duyệt',
    'settings.who.onlyYou': 'Chỉ bạn ({name})',
    'settings.who.owner': 'chủ sở hữu',
    'settings.lock.title': 'Sổ đã khóa đến ngày',
    'settings.lock.none': 'Chưa khóa sổ',
    'settings.lock.open': 'Cuối tháng',
    'settings.lock.what':
      'Không chứng từ nào có ngày từ ngày này trở về trước được ghi sổ.',
    'settings.draftsFor.what':
      'Người được coi là đã yêu cầu các bản nháp của agent, theo quy tắc người duyệt thứ hai.',
    'settings.owners.shareholder': '{party}: {shares} cổ phần ({percent}%)',
    'settings.owners.noShareholders': 'Chưa ghi nhận cổ đông nào',
    'settings.owners.partner': '{party}: {percent}',
    'settings.owners.partnerSplit': '{party}: {profit} lợi nhuận, {loss} lỗ',
    'settings.owners.noPartners': 'Chưa ghi nhận thành viên nào',
    'settings.owners.charter':
      'Có hiệu lực từ {date}: {use} thặng dư phân phối theo mức độ sử dụng',
    'settings.owners.noCharter': 'Chưa ghi nhận điều lệ',
    'settings.owners.members': 'Thành viên',
    'settings.owners.membersValue': 'Sổ đăng ký thành viên và vốn góp.',
    'settings.owners.units': 'Căn hộ và chủ sở hữu',
    'settings.owners.unitsValue': 'Danh sách căn hộ và chủ sở hữu từng căn.',
    'settings.owners.associationUnset': 'Chưa chọn',
    'household.taxStatusChange': 'Thay đổi',
    'household.taxStatusChangeLabel': 'Đổi tình trạng thuế trong Cài đặt',
    'credentials.draftsFor.moved':
      'Việc agent soạn cho ai được đặt trong Cài đặt, mục Phê duyệt.',
    'credentials.draftsFor.movedLink': 'Mở trong Cài đặt',
    'settings.cit.nonDeductible.other':
      '{count} tài khoản chi phí không được trừ',
    'settings.cit.interest.other': '{count} tài khoản chi phí lãi vay',
    'settings.cit.interestIncome.other': '{count} tài khoản thu nhập lãi',
    'settings.who.value.other': 'Bạn ({name}) và {count} người duyệt có tên',
    'settings.group.tax': 'Thuế',
    'settings.group.owners': 'Chủ sở hữu và thành viên',
    'settings.group.approvals': 'Phê duyệt',
    'settings.group.selling': 'Bán hàng',
    'settings.group.stock': 'Hàng tồn kho',
    'settings.group.accounts': 'Tài khoản Pacioli ghi sổ vào',
    'settings.group.people': 'Agent của bạn và người dùng',
    'settings.agentSet.notSet': 'Chưa đặt: hãy nhờ agent của bạn',
    'settings.agentSet.partPay.title': 'Thanh toán từng phần',
    'settings.agentSet.partPay.what':
      'Bật: một hóa đơn có thể được trả qua nhiều lần. Tắt: mỗi lần thanh toán tất toán trọn hóa đơn.',
    'settings.agentSet.terms.title': 'Thời hạn thanh toán',
    'settings.agentSet.terms.what':
      'Hóa đơn đến hạn sau ngày lập bấy nhiêu ngày, trừ khi khách hàng hoặc nhà cung cấp có thời hạn riêng.',
    'settings.agentSet.terms.value': 'Bán hàng: {sales} · Mua hàng: {purchase}',
    'settings.agentSet.terms.none': 'đến hạn ngay ngày lập hóa đơn',
    'settings.agentSet.terms.noneAtAll':
      'Không có thời hạn mặc định; thời hạn riêng của khách hàng hoặc nhà cung cấp vẫn áp dụng',
    'settings.agentSet.numbers.title': 'Số chứng từ',
    'settings.agentSet.numbers.what':
      'Số mà chứng từ tiếp theo của mỗi loại sẽ nhận.',
    'settings.agentSet.numbers.line': '{type}: số tiếp theo {name}',
    'settings.agentSet.pricing.title': 'Chiết khấu và giá',
    'settings.agentSet.pricing.what':
      'Hóa đơn được dùng những công cụ giá và chiết khấu nào.',
    'settings.agentSet.pricing.value':
      'Quy tắc giá: {rules} · Mã giảm giá: {coupons} · Chiết khấu: {discounts}',
    'settings.agentSet.till.title': 'Quầy bán hàng',
    'settings.agentSet.till.what': 'Nơi thu ngân nhận tiền trực tiếp.',
    'settings.agentSet.stock.valuation': 'Phương pháp tính giá xuất kho',
    'settings.agentSet.stock.valuationWhat':
      'Cách tính giá vốn của hàng đã bán.',
    'settings.agentSet.stock.fixedWhy':
      'Cố định từ khi đã ghi sổ hàng tồn kho: đổi phương pháp sẽ làm thay đổi giá trị đã ghi sổ.',
    'settings.agentSet.stock.fifo': 'Nhập trước, xuất trước (FIFO)',
    'settings.agentSet.stock.movingAverage': 'Bình quân gia quyền di động',
    'settings.agentSet.stock.location': 'Kho mặc định',
    'settings.agentSet.stock.locationWhat':
      'Hàng được ghi vào kho này khi chứng từ không ghi kho nào.',
    'settings.agentSet.stock.accounts': 'Tài khoản hàng tồn kho',
    'settings.agentSet.stock.accountsWhat':
      'Nơi ghi sổ hàng nhập kho và hàng bán.',
    'settings.agentSet.stock.inHand': 'Hàng tồn kho: {account}',
    'settings.agentSet.stock.notBilled': 'Đã nhận, chưa có hóa đơn: {account}',
    'settings.agentSet.stock.cogs': 'Giá vốn hàng bán: {account}',
    'settings.agentSet.acc.exchange': 'Lãi, lỗ và đánh giá lại tỷ giá',
    'settings.agentSet.acc.exchangeWhat': 'Nơi ghi sổ chênh lệch tỷ giá.',
    'settings.agentSet.acc.gain': 'Lãi: {account}',
    'settings.agentSet.acc.loss': 'Lỗ: {account}',
    'settings.agentSet.acc.revaluation': 'Đánh giá lại: {account}',
    'settings.agentSet.acc.discount': 'Chiết khấu',
    'settings.agentSet.acc.discountWhat': 'Nơi ghi sổ chiết khấu trên hóa đơn.',
    'settings.agentSet.acc.writeOff': 'Xóa nợ và làm tròn',
    'settings.agentSet.acc.writeOffWhat':
      'Nơi ghi các khoản nợ được xóa và chênh lệch làm tròn.',
    'settings.agentSet.acc.writeOffLine': 'Xóa nợ: {account}',
    'settings.agentSet.acc.roundOffLine': 'Làm tròn: {account}',
    'settings.agentSet.acc.payroll': 'Ánh xạ bảng lương',
    'settings.agentSet.acc.payrollWhat': 'Cách ghi sổ các cột của bảng lương.',
    'settings.agentSet.people.agentKey': 'Kết nối agent',
    'settings.agentSet.people.agentKeyValue':
      'Cách agent của bạn đăng nhập vào sổ sách này.',
    'settings.agentSet.people.signIns': 'Mã đăng nhập',
    'settings.agentSet.people.signInsValue': 'Người duyệt có tên và người xem.',
    'settings.agentSet.people.cashiers': 'Thu ngân',
    'settings.agentSet.terms.days.other': '{count} ngày',
    'settings.agentSet.till.count.other': '{count} quầy',
    // task set3 P3b (Product/UX P3a): card clearing's saved line and value.
    'settings.cardClearing.on':
      'Đã bật tài khoản trung gian thẻ cho “{method}”.',
    'settings.cardClearing.fees': 'Phí ghi vào {fees}.',
    // task set3 P3b (G3 S10e item 3): a foundation's refusals in words.
    'foundation.refused.notOnDay':
      'Vào ngày {date}, công ty không phải là quỹ tư nhân, nên không ghi nhận giá trị đầu tư cho ngày đó.',
    'foundation.refused.from': 'Công ty là quỹ tư nhân từ ngày {date}.',
    'foundation.refused.notInYear':
      'Năm {year}, công ty không phải là quỹ tư nhân, nên không có số liệu Form 990-PF nào để ghi.',
    'foundation.refused.noSuchYear':
      'Không có năm tài chính nào của công ty bắt đầu trong năm {year}.',
    'foundation.refused.beforeTheForm':
      'Số liệu Form 990-PF không có cho năm {year}: hãy chọn năm sau đó.',
    // task set3 P3: verifier P2 follow-ups.
    'settings.draftsFor.named': 'một người duyệt có tên ({id})',
    // task set3 P3: card clearing, a change row.
    'settings.cardClearing.short':
      'Doanh thu bằng thẻ nằm chờ trên tài khoản trung gian cho đến khi đơn vị xử lý thẻ chuyển tiền về ngân hàng.',
    'settings.cardClearing.short.owner': 'Tiền bán hàng bằng thẻ được theo dõi riêng cho đến khi đơn vị xử lý thẻ chuyển về ngân hàng.',
    'settings.cardClearing.alreadyOn':
      '“{method}” đã dùng tài khoản trung gian thẻ: hãy nhập phương thức khác, hoặc bấm Hủy.',
    // task set3 P3: an association's kind and late-fee rows.
    'settings.association.what':
      'Quyết định cách bản xem trước Form 1120-H đo kiểm tra nhà ở 85%.',
    'settings.association.choose': 'Hãy chọn một loại, hoặc Hủy.',
    'settings.association.same':
      'Đó đã là loại hiện tại: hãy chọn loại kia, hoặc Hủy.',
    'lateFee.what':
      'Khoản phí quá hạn bị tính phí trễ hạn thế nào; agent của bạn soạn phí theo quy định này.',
    'lateFee.choice.none': 'Không tính phí trễ hạn',
    'lateFee.choice.charge': 'Tính phí trễ hạn',
    'lateFee.same': 'Đó đã là quy định hiện tại: hãy sửa một ô, hoặc Hủy.',
    'lateFee.sameNone':
      'Chưa có quy định nào để xóa: hãy chọn Tính phí trễ hạn, hoặc Hủy.',
    'company.title': 'Công ty',
    'company.notSet': 'Chưa có',
    'company.saved': 'Đã lưu.',
    'company.unchanged': 'Không có gì thay đổi: đây là thông tin đã lưu.',
    'company.savedReadFailed': '{saved} Trang chưa đọc lại được phần cài đặt: hãy tải lại trang để xem.',
    'company.lapsed.other': '{count} hóa đơn đã duyệt giờ cần duyệt lại.',
    'company.lapsedNext': 'Hãy yêu cầu agent gửi duyệt lại các hóa đơn này.',
    'company.lapsedSee': 'Xem trong Phê duyệt, mục “Đã thay đổi sau yêu cầu”',
    'company.lapse.address.other': 'Hóa đơn đã duyệt nhưng chưa ghi sổ mang địa chỉ của công ty. Lưu địa chỉ mới thì {count} hóa đơn đã duyệt sẽ cần duyệt lại.',
    'company.lapse.taxCode.other': 'Hóa đơn đã duyệt đang chờ ghi sổ in mã số thuế này trên hóa đơn điện tử. Lưu mã mới thì {count} hóa đơn đã duyệt sẽ cần duyệt lại.',
    'company.lapse.email.other': 'Hóa đơn đã duyệt đang chờ ghi sổ in email này trên hóa đơn điện tử. Lưu email mới thì {count} hóa đơn đã duyệt sẽ cần duyệt lại.',
    'company.lapse.name.other': 'Hóa đơn đã duyệt đang chờ ghi sổ in tên này trên hóa đơn điện tử. Lưu tên mới thì {count} hóa đơn đã duyệt sẽ cần duyệt lại.',
    'company.name.label': 'Tên',
    'company.name.help': 'Có trên mọi hóa đơn và báo cáo.',
    'company.name.field': 'Tên mới',
    'company.tax.label.vn': 'Mã số thuế (MST)',
    'company.tax.label.us': 'EIN',
    'company.tax.label.sg': 'UEN và số đăng ký GST',
    'company.tax.label.in': 'GSTIN',
    'company.tax.label.pl': 'NIP',
    'company.tax.label.default': 'Mã số thuế',
    'company.tax.help.vn': '10 chữ số, hoặc 13 chữ số với đơn vị phụ thuộc, ví dụ 0101234567 hoặc 0101234567-001.',
    'company.tax.help.vnHousehold': '10 chữ số, 13 chữ số với đơn vị phụ thuộc, hoặc số định danh cá nhân 12 chữ số của chủ hộ.',
    'company.tax.help.us': '9 chữ số, ví dụ 12-3456789.',
    'company.tax.help.in': '15 ký tự, ví dụ 27AAPFU0939F1ZV.',
    'company.tax.help.pl': '10 chữ số, ví dụ 123-456-32-18.',
    'company.tax.refused.TAX_CODE_VN_SHAPE': 'Mã số thuế gồm 10 chữ số, hoặc 13 chữ số với đơn vị phụ thuộc, ví dụ 0101234567 hoặc 0101234567-001.',
    'company.tax.refused.TAX_CODE_VN_HOUSEHOLD_SHAPE': 'Mã số thuế của hộ kinh doanh gồm 10 chữ số, 13 chữ số với đơn vị phụ thuộc, hoặc số định danh cá nhân 12 chữ số của chủ hộ.',
    'company.tax.refused.TAX_CODE_EIN_SHAPE': 'EIN gồm 9 chữ số, ví dụ 12-3456789.',
    'company.tax.refused.TAX_CODE_GSTIN_SHAPE': 'Đây không phải GSTIN: GSTIN gồm 15 ký tự (mã bang, PAN, số thứ tự, một chữ hoặc số, và ký tự kiểm tra), ví dụ 27AAPFU0939F1ZV.',
    'company.tax.refused.TAX_CODE_NIP_SHAPE': 'NIP gồm 10 chữ số, ví dụ 123-456-32-18.',
    'company.tax.refused.TAX_CODE_NIP_CHECK': 'Chữ số cuối của NIP này không khớp với các chữ số còn lại, nên có một chữ số bị sai. Hãy đối chiếu với giấy đăng ký của công ty.',
    'company.tax.sgValue': 'UEN {uen} · Số đăng ký GST {gst}',
    'company.tax.what': 'In trên mọi hóa đơn và tờ khai.',
    'company.tax.whatSg': 'In trên hóa đơn thuế và tờ khai GST F5.',
    'company.tax.emptyClears': 'Để trống để xóa.',
    'company.emptyClears': 'Để trống để xóa.',
    'company.address.label': 'Địa chỉ',
    'company.address.help': 'In trên mọi hóa đơn.',
    'company.address.addressLine1': 'Địa chỉ, dòng 1',
    'company.address.addressLine2': 'Địa chỉ, dòng 2 (không bắt buộc)',
    'company.address.city': 'Thành phố, phường hoặc xã',
    'company.address.state': 'Tỉnh, thành phố (không bắt buộc)',
    'company.address.postalCode': 'Mã bưu chính (không bắt buộc)',
    'company.address.country': 'Quốc gia',
    'company.address.required': 'Hãy điền ô này.',
    'company.email.label': 'Email',
    'company.email.help': 'In trên hóa đơn để khách hàng liên hệ lại.',
    'company.phone.label': 'Điện thoại',
    'company.phone.help': 'In trên hóa đơn.',
    'company.country.label': 'Quốc gia',
    'company.currency.label': 'Tiền tệ',
    'company.fiscalYear.label': 'Năm tài chính',
    'company.fiscalYear.value': '{start} đến {end}',
    'company.fiscalYear.why': 'Đặt khi tạo công ty. Năm nào cũng gồm các tháng như nhau.',
    'company.chart.label': 'Hệ thống tài khoản',
    'company.chart.why': 'Đi theo loại hình tổ chức.',
    'company.fixedWhy': 'Đặt khi tạo công ty.',
    'company.zone.countryChosen': 'Bấm Lưu để dùng múi giờ của quốc gia.',
    'company.zone.utcChosen': 'Bấm Lưu để quay lại UTC.',
    'company.orgType.pickAnother': 'Hãy chọn một loại hình khác với loại hình hiện tại của công ty.',
    'company.log.change': '{what}: {before} → {after}',
    'company.log.noChange': 'Thông tin công ty: không thay đổi',
    'needsYou.heading': 'Việc cần bạn',
    'needsYou.none': 'Hiện không có việc gì cần bạn.',
    'needsYou.actionName': '{action}: {title}',
    'statusBand.label': 'Tình hình sổ sách',
    'nav.bank': 'Ngân hàng',
    'nav.vat': 'Bảng kê VAT',
    'nav.activity': 'Hoạt động của agent',
    'period.from': 'Từ ngày',
    'period.to': 'Đến ngày',
    'period.apply': 'Xem',
    'period.toBeforeFrom': 'Đến ngày đứng trước Từ ngày.',
    'date.placeholder': 'YYYY-MM-DD',
    'date.pick': 'Chọn ngày',
    'date.format': 'Nhập ngày theo dạng {pattern}, ví dụ 2026-12-31.',
    'date.noSuchDay':
      'Không có ngày {date}. Hãy nhập một ngày có thật, ví dụ 2026-12-31.',
    'statement.columns': 'Cột',
    'statement.columns.none': 'Một cột',
    'statement.columns.monthly': 'Theo tháng',
    'statement.columns.quarterly': 'Theo quý',
    'statement.columns.yearly': 'Theo năm',
    'statement.columns.costCenter': 'Theo trung tâm chi phí',
    'statement.columns.project': 'Theo dự án',
    'statement.cooperative': 'Hợp tác xã phải áp dụng Thông tư 71/2024 cho các năm tài chính từ 2025. Các báo cáo ở đây theo Thông tư 133. Đừng nộp các báo cáo này.',
    'statement.frame': '{title}: cuộn ngang khi rộng hơn trang',
    'statement.openLedger': '{amount}: sổ cái của {account}, {column}',
    'statement.openPl':
      '{amount}: báo cáo kết quả kinh doanh tương ứng, {column}',
    'pl.withClosingEntries':
      'Ở đây có tính các bút toán khóa sổ, như bảng cân đối kế toán.',
    'cf.tieOut':
      'Tiền đầu kỳ {opening} + thay đổi thuần {change} = tiền cuối kỳ {closing}, đúng như các tài khoản tiền.',
    'cf.tieOutBroken':
      'Tiền đầu kỳ {opening} + thay đổi thuần {change} không bằng tiền cuối kỳ {closing} theo các tài khoản tiền. Hãy kiểm tra cách phân loại bên dưới.',
    'cf.tieOutBrought':
      'Tiền đầu kỳ {opening} + số dư đầu kỳ mang sang {brought} + thay đổi thuần {change} = tiền cuối kỳ {closing}, đúng như các tài khoản tiền.',
    'cf.tieOutBroughtBroken':
      'Tiền đầu kỳ {opening} + số dư đầu kỳ mang sang {brought} + thay đổi thuần {change} không bằng tiền cuối kỳ {closing} theo các tài khoản tiền. Hãy kiểm tra cách phân loại bên dưới.',
    'cf.tieOutEntry': '{entry}, {date}',
    'cf.openingIncludesOne': '{amount} (gồm số dư đầu kỳ của {entries})',
    'cf.openingIncludesMany': '{amount} (gồm số dư đầu kỳ của {entries})',
    'cf.tieOutColumns': 'Từng cột khớp số thế nào',
    'cf.tieOutColumnsBroken': 'Từng cột khớp số thế nào: có cột không khớp',
    'side.dr': 'Nợ',
    'side.cr': 'Có',
    'home.waitingCount': '{what} đang chờ',
    'list.and': ' và ',
    'count.batch.other': '{count} lô',
    'count.single.other': '{count} yêu cầu đơn lẻ',
    'count.document.other': '{count} chứng từ',
    'posting.next': 'Đã phê duyệt. Agent sẽ ghi sổ ở bước tiếp theo ({tool}).',
    'posting.advancing':
      'Đã ghi sổ {posted}/{documents}. Agent ghi sổ phần còn lại ({tool}).',
    'summary.cancel': 'hủy',
    'summary.agentReason': 'Agent: {reason}',
    'summary.agentReasonHint':
      'Lý do agent đưa ra khi lập bút toán này. Lý do không thuộc nội dung bạn phê duyệt.',
    'tb.title': 'Bảng cân đối số phát sinh',
    'tb.format': 'Dạng',
    'tb.format.plain': 'Theo tài khoản',
    'tb.format.tt133': 'TT133 (Bảng CĐSPS)',
    'tb.col.account': 'Tài khoản',
    'tb.col.opening': 'Số dư đầu kỳ',
    'tb.col.period': 'Phát sinh trong kỳ',
    'tb.col.closing': 'Số dư cuối kỳ',
    'tb.empty': 'Không có phát sinh trong kỳ.',
    'tb.unbalanced':
      'Bảng cân đối không cân. Hãy báo cho nhóm phát triển; sổ sách cần được kiểm tra.',
    'ledger.title': 'Sổ chi tiết',
    'ledger.pick': 'Mở một tài khoản từ bảng cân đối.',
    'ledger.opening': 'Số dư đầu kỳ',
    'ledger.openingEntry': 'Bút toán số dư đầu kỳ',
    'ledger.openingIncludes': 'gồm bút toán số dư đầu kỳ',
    'ledger.closing': 'Số dư cuối kỳ',
    'ledger.totals': 'Cộng phát sinh trong kỳ',
    'ledger.empty': 'Tài khoản không có phát sinh trong kỳ.',
    'ledger.filters': 'Như báo cáo tính:',
    'ledger.filter.costCenter': 'trung tâm chi phí {name}',
    'ledger.filter.noCostCenter': 'không có trung tâm chi phí',
    'ledger.filter.project': 'dự án {name}',
    'ledger.filter.noProject': 'không có dự án',
    'ledger.filter.closingExcluded': 'không tính bút toán khóa sổ',
    'ledger.filter.sinceFiscalYear': 'số dư đầu từ {date}, đầu năm tài chính',
    'ledger.filter.movement': 'phát sinh trong kỳ {amount}',
    'ledger.filter.inCashFlow': '(trong báo cáo lưu chuyển tiền tệ: {amount})',
    'ledger.filter.clear': 'Xem toàn bộ sổ cái',
    'ledger.col.date': 'Ngày',
    'ledger.col.document': 'Chứng từ',
    'ledger.col.party': 'Đối tượng',
    'ledger.col.remark': 'Diễn giải',
    'ledger.col.balance': 'Số dư',
    'ledger.col.foreign': 'Số tiền ({currency})',
    'ledger.col.foreignBalance': 'Số dư ({currency})',
    'ledger.problems':
      'Sổ chi tiết trả về không khớp. Hãy báo cho nhóm phát triển.',
    'ledger.problemRunning': 'Số dư lũy kế sai tại {doc} ({date}).',
    'ledger.problemTotals': 'Tổng phát sinh không bằng tổng các dòng.',
    'ledger.problemClosing': 'Số dư cuối kỳ không bằng đầu kỳ cộng các dòng.',
    'ledger.problemRunningForeign':
      'Số dư lũy kế ngoại tệ sai tại {doc} ({date}).',
    'ledger.problemClosingForeign':
      'Số dư ngoại tệ cuối kỳ không bằng đầu kỳ cộng các dòng.',
    'ledger.group':
      'Tài khoản tổng hợp: các dòng của các tài khoản chi tiết ({accounts}).',
    'ledger.groupOwn':
      'Kèm các dòng ghi thẳng vào tài khoản tổng hợp này hoặc một tài khoản tổng hợp cấp dưới: {accounts}.',
    'docStatus.Draft': 'Nháp',
    'docStatus.Submitted': 'Đã ghi sổ',
    'docStatus.Cancelled': 'Đã hủy',
    'docStatus.Paid': 'Đã ghi sổ · đã thanh toán',
    'docStatus.Unpaid': 'Đã ghi sổ · chưa thanh toán',
    'docStatus.PartlyPaid': 'Đã ghi sổ · thanh toán một phần',
    'docStatus.Applied': 'Đã ghi sổ · đã cấn trừ',
    'docStatus.RefundDue': 'Đã ghi sổ · phải hoàn tiền',
    'docStatus.Refunded': 'Đã ghi sổ · đã hoàn tiền',
    'docStatus.RefundDue.supplier': 'Đã ghi sổ · chờ nhận lại tiền',
    'docStatus.Refunded.supplier': 'Đã ghi sổ · đã nhận lại tiền',
    'docType.SalesInvoice': 'Hóa đơn bán hàng',
    'docType.SalesInvoice.return': 'Chứng từ hàng bán trả lại',
    'docType.PurchaseInvoice': 'Hóa đơn mua hàng',
    'docType.PurchaseInvoice.return': 'Chứng từ trả lại hàng mua',
    'docType.Payment': 'Thanh toán',
    'docType.Payment.Receive': 'Thu tiền',
    'docType.Payment.Pay': 'Chi tiền',
    'docType.JournalEntry': 'Bút toán',
    'docType.Shipment': 'Phiếu xuất kho bán hàng',
    'docType.PurchaseReceipt': 'Phiếu nhập kho mua hàng',
    'docType.StockMovement': 'Phiếu kho',
    'docType.StockMovement.MaterialReceipt': 'Phiếu nhập kho',
    'docType.StockMovement.MaterialIssue': 'Phiếu xuất kho',
    'docType.StockMovement.MaterialTransfer': 'Phiếu chuyển kho',
    'docType.StockMovement.Manufacture': 'Phiếu sản xuất',
    'docType.SalesQuote': 'Báo giá',
    'docType.Shipment.return': 'Phiếu nhập kho hàng bán trả lại',
    'docType.PurchaseReceipt.return': 'Phiếu xuất kho trả lại hàng mua',
    'paymentType.Receive': 'Thu tiền',
    'paymentType.Pay': 'Chi tiền',
    'page.notFound':
      'Không tìm thấy mục này: có thể đã bị hủy, hoặc liên kết đã cũ.',
    'docPage.draft': 'Chứng từ nháp: chưa ghi sổ gì.',
    'docPage.cancelled':
      'Đã hủy: các bút toán đã được đảo (gạch ngang bên dưới).',
    'docPage.ledger': 'Bút toán sổ cái',
    'docPage.noLedger': 'Không có bút toán.',
    'docPage.reverted': 'Các dòng gạch ngang đã được đảo khi hủy.',
    'docPage.approvals': 'Phê duyệt',
    'docPage.noApprovals': 'Không có yêu cầu phê duyệt nào cho chứng từ này.',
    'docPage.inBatch': 'chứng từ thứ {position}/{count} trong lô',
    'docPage.settlements': 'Cấn trừ công nợ',
    'docPage.settledBy': 'Được cấn trừ bởi bút toán:',
    'docPage.notSettledByJe':
      'Chưa có bút toán đã ghi sổ nào cấn trừ hóa đơn này.',
    // Issue 231: the Related records card and the link picker.
    'linkedRecords.title': 'Chứng từ liên quan',
    'linkedRecords.bankLine': 'Dòng sao kê',
    'linkedRecords.how.settles': 'Cấn trừ',
    'linkedRecords.how.settlesLine': 'Cấn trừ (dòng {line})',
    'linkedRecords.how.revalues': 'Đánh giá lại',
    'linkedRecords.how.revaluesLine': 'Đánh giá lại (dòng {line})',
    'linkedRecords.how.corrects': 'Điều chỉnh chiết khấu của',
    'linkedRecords.how.linked': 'Liên kết',
    'linkedRecords.how.bankLine': 'Từ ngân hàng',
    'linkedRecords.how.linkedHere': 'Được liên kết từ',
    'linkedRecords.how.correctedBy': 'Chiết khấu được điều chỉnh bởi',
    'linkedRecords.how.movesPartOf': 'Chuyển sang năm sau một phần của',
    'linkedRecords.how.partMovedBy': 'Một phần được chuyển sang năm sau bởi',
    'linkedRecords.total': 'tổng {amount}',
    'linkedRecords.totalWord': 'tổng',
    'linkedRecords.col.how': 'Quan hệ',
    'linkedRecords.col.record': 'Chứng từ',
    'linkedRecords.col.date': 'Ngày',
    'linkedRecords.col.detail': 'Đối tượng hoặc diễn giải',
    'linkedRecords.col.amount': 'Số tiền',
    'linkedRecords.col.signed': 'Thuộc nội dung được duyệt',
    'linkedRecords.status.draft': 'bản nháp',
    'linkedRecords.status.cancelled': 'đã hủy',
    'linkedRecords.status.missing': 'không còn',
    'linkedRecords.change.added': 'thêm sau khi xin duyệt',
    'linkedRecords.change.removed': 'bỏ sau khi xin duyệt',
    'linkedRecords.changedSince': 'Các liên kết đã đổi sau khi xin duyệt, nên yêu cầu đã cũ. Dưới đây là các liên kết đã ký, có đánh dấu thay đổi.',
    'linkedRecords.signed': 'Thuộc nội dung được duyệt',
    'linkedRecords.notSigned': 'Không thuộc nội dung được duyệt',
    'linkedRecords.hint.form': 'Không bắt buộc: liên kết hóa đơn, khoản thu chi, bút toán hoặc dòng sao kê mà bút toán này điều chỉnh, để người duyệt thấy lý do.',
    'linkedRecords.hint.own': 'Chưa liên kết gì. Hãy liên kết hóa đơn, khoản thu chi, bút toán hoặc dòng sao kê mà bút toán này điều chỉnh, để người duyệt thấy lý do.',
    'linkedRecords.hint.agent': 'Chưa liên kết gì: không chứng từ nào cho biết bút toán này điều chỉnh gì. {agent} lập bản nháp và liên kết chứng từ cho nó.',
    'linkedRecords.hint.person': 'Chưa liên kết gì: không chứng từ nào cho biết bút toán này điều chỉnh gì. {person} lập bản nháp và có thể liên kết chứng từ.',
    'linkedRecords.hint.unknown': 'Chưa liên kết gì: không chứng từ nào cho biết bút toán này điều chỉnh gì.',
    'linkedRecords.pick.title': 'Liên kết chứng từ',
    'linkedRecords.pick.type': 'Loại chứng từ',
    'linkedRecords.pick.search': 'Tìm chứng từ đã ghi sổ',
    'linkedRecords.pick.searchHelp': 'Tìm chứng từ đã ghi sổ theo số, đối tượng hoặc số tiền.',
    'linkedRecords.pick.searching': 'Đang tìm…',
    'linkedRecords.pick.none': 'Không có chứng từ đã ghi sổ nào khớp.',
    'linkedRecords.pick.add': 'Liên kết {name}',
    'linkedRecords.pick.remove': 'Bỏ {name}',
    'linkedRecords.pick.chosen': 'Sẽ liên kết',
    'linkedRecords.pick.max': 'Tối đa 20 chứng từ liên kết.',
    'linkedRecords.pick.save': 'Lưu liên kết',
    'linkedRecords.pick.saving': 'Đang lưu…',
    'linkedRecords.pick.saved': 'Đã lưu liên kết. Nếu đã xin duyệt, hãy xin lại: yêu cầu cũ không còn đúng.',
    'linkedRecords.refused.JOURNAL_LINK_NOT_FOUND': 'Không có chứng từ này.',
    'linkedRecords.refused.JOURNAL_LINK_TWICE': 'Đã liên kết rồi.',
    'linkedRecords.refused.JOURNAL_LINK_TOO_MANY': 'Tối đa 20 chứng từ liên kết.',
    'linkedRecords.refused.JOURNAL_LINK_DRAFT': 'Không liên kết được bản nháp: hãy liên kết khi đã ghi sổ.',
    'linkedRecords.refused.JOURNAL_LINK_SELF': 'Bút toán không tự liên kết với chính nó.',
    'linkedRecords.refused.JOURNAL_LINK_SETTLED_BY_LINE': 'Một dòng của bút toán này đã cấn trừ hoặc đánh giá lại chứng từ đó, nên đã liên quan mà không cần liên kết.',
    'linkedRecords.refused.JOURNAL_LINK_BANK_LINE': 'Dòng sao kê của chính bút toán này đã liên quan, không cần liên kết.',
    'linkedRecords.refused.JOURNAL_LINK_CORRECTS': 'Bút toán này điều chỉnh chiết khấu của hóa đơn đó, nên đã liên quan, không cần liên kết.',
    'linkedRecords.refused.notLinked': 'Chưa liên kết: {message}',
    'ownFiles.attach': 'Đính kèm tệp',
    'ownFiles.types': 'PDF, PNG, JPEG, WebP, XML, CSV hoặc Excel, mỗi tệp tối đa 10 MB.',
    'ownFiles.none': 'Chưa có tệp. Đính kèm chứng từ gốc của bản nháp này (biên lai, hóa đơn, bảng tính) để người duyệt đối chiếu.',
    'ownFiles.sending': 'Đang đính kèm {n}/{count}: {file}',
    'ownFiles.attached': 'Số tệp đã đính kèm: {count}.',
    'ownFiles.already': '{file} đã được đính kèm (tên {as}): không gửi lại.',
    'ownFiles.renamed': 'Bản nháp đã có tệp tên {file}, nên tệp mới được đính kèm với tên {as}.',
    'ownFiles.chipRenamed': 'Đã chọn một tệp tên {file}, nên tệp này sẽ được đính kèm với tên {as}.',
    'ownFiles.chosenAgain': 'Đã chọn {file} rồi.',
    'ownFiles.removed': 'Đã gỡ {file} khỏi bản nháp.',
    'ownFiles.putBackAs': 'Đã khôi phục {file}: đúng tệp cũ, nên không có gì đã duyệt bị thay đổi.',
    'ownFiles.notAttached': 'Các tệp sau chưa được đính kèm:',
    'ownFiles.pick.type': 'Không nhận loại tệp này. Hãy chuyển sang PDF, hoặc dùng ảnh, XML, CSV hay Excel.',
    'ownFiles.pick.size': 'Lớn hơn 10 MB. Hãy giảm dung lượng (PDF độ phân giải thấp hơn, hoặc tách ra) rồi đính kèm lại.',
    'ownFiles.pick.empty': 'Tệp trống.',
    'ownFiles.remove': 'Gỡ',
    'ownFiles.removeNamed': 'Gỡ {file}',
    'ownFiles.missing': 'Bị thiếu',
    'ownFiles.missingOwn': 'Tệp không còn trong thư mục của công ty. Bản ghi và mã băm vẫn còn: hãy khôi phục bản sao có đúng SHA-256 này, hoặc gỡ tệp.',
    'ownFiles.missingOther': 'Tệp không còn trong thư mục của công ty. Chỉ có thể khôi phục từ một bản sao có đúng SHA-256 này.',
    'ownFiles.putBack': 'Khôi phục tệp',
    'ownFiles.putBackNamed': 'Khôi phục {file}',
    'ownFiles.signedMissing': 'Một tệp mà yêu cầu duyệt này đã ký bị thiếu trong thư mục của công ty. Nội dung đã ký vẫn nguyên vẹn (mã băm); chỉ bản sao bị mất.',
    'ownFiles.waiting': 'Bản nháp này đang chờ duyệt. Thay đổi tệp hoặc chứng từ liên kết sẽ khiến phải gửi duyệt lại.',
    'ownFiles.ask.title': 'Phê duyệt',
    'ownFiles.ask.stale': 'Bản nháp đã thay đổi sau lần gửi duyệt trước, nên yêu cầu đó không còn ghi sổ được. Hãy gửi duyệt lại.',
    'ownFiles.refused.notYours': 'Chỉ người lập bản nháp mới thay đổi tệp ở đây.',
    'ownFiles.refused.notSame': 'Không phải cùng một tệp: SHA-256 khác với mã bản nháp ghi nhận. Không có gì được gửi.',
    'ownFiles.missingPosted': 'Tệp không còn trong thư mục của công ty. Chứng từ đã ghi sổ và mã băm vẫn còn: hãy khôi phục bản sao có đúng SHA-256 này; nội dung chứng từ không thay đổi.',
    'ownFiles.refused.notSamePosted': 'Không phải cùng một tệp: SHA-256 khác với mã chứng từ này ghi nhận. Không có gì được lưu.',
    'ownFiles.refused.type': 'Không nhận loại tệp này. Hãy chuyển sang PDF, hoặc dùng ảnh, XML, CSV hay Excel.',
    'ownFiles.refused.mismatch': 'Nội dung không đúng với tên tệp (các byte đầu không khớp). Hãy lưu lại đúng định dạng.',
    'ownFiles.refused.size': 'Lớn hơn 10 MB. Hãy giảm dung lượng rồi đính kèm lại.',
    'ownFiles.refused.notDraft': 'Không còn là bản nháp: chỉ đính kèm tệp vào bản nháp.',
    'ownFiles.onDraftPage': 'Đã có yêu cầu phê duyệt: hãy thay đổi tệp trên trang của bản nháp, nơi cho biết thay đổi ảnh hưởng thế nào đến yêu cầu.',
    'ownFiles.openDraft': 'Mở bản nháp',
    'ownFiles.attachedBy': 'Đính kèm bởi {who}',
    'ownFiles.attachedAtBy': 'Đính kèm lúc {at} bởi {who}',
    'ownFiles.putBackBy': 'Khôi phục bởi {who}',
    'ownFiles.putBackAtBy': 'Khôi phục lúc {at} bởi {who}',
    'settles.label': 'Cấn trừ',
    'settles.party': 'Tất cả cho {party}',
    // Issue 317: a refund of a credit or debit note, and what to check first.
    'settles.titleRefund': 'Khoản hoàn tiền này tất toán gì',
    'settles.thisRefund': 'Khoản hoàn này',
    'settles.thisTie': 'Gắn bằng bút toán này',
    'settles.payBack.now': 'Còn phải hoàn',
    'settles.payBack.after': 'Còn phải hoàn sau đó',
    'settles.payBack.stillOwed': 'Còn phải hoàn',
    'settles.getBack.now': 'Còn được nhận lại',
    'settles.getBack.after': 'Còn được nhận lại sau đó',
    'settles.getBack.stillOwed': 'Còn được nhận lại',
    'settles.overRefund': 'Hoàn nhiều hơn số còn lại {amount}',
    'settles.before': 'Đã hoàn trước đó: {doc}, {date}, {amount}',
    'settle.tiedBy': 'gắn bằng {entry}',
    'refundCheck.title': 'Hãy kiểm tra khoản hoàn tiền này trước khi duyệt',
    'refundCheck.batchTitle': 'Hãy kiểm tra {count} khoản hoàn tiền này trước khi duyệt',
    'refundCheck.see': 'Xem cần kiểm tra gì',
    'refundCheck.maybe.customer': 'Có thể {party} đã được hoàn tiền: {doc} ngày {date} đã chi {amount} và chưa gắn với chứng từ hàng bán trả lại nào.',
    'refundCheck.maybe.supplier': 'Có thể {party} đã trả lại tiền: {doc} ngày {date} đã thu {amount} và chưa gắn với chứng từ trả lại hàng mua nào.',
    'refundCheck.less.customer': 'Không kể các hóa đơn chưa thanh toán, {account} cho thấy bạn còn phải trả {party} {owed}, ít hơn {notes} theo các chứng từ hàng bán trả lại.',
    'refundCheck.less.supplier': 'Không kể các hóa đơn chưa thanh toán, {account} cho thấy {party} còn phải trả bạn {owed}, ít hơn {notes} theo các chứng từ trả lại hàng mua.',
    'refundCheck.also.customer': '{doc} ngày {date} cũng đã chi cho {party} {amount} và chưa gắn với chứng từ hàng bán trả lại nào. Hãy kiểm tra xem đó có phải khoản hoàn này không.',
    'refundCheck.also.supplier': '{doc} ngày {date} cũng đã thu từ {party} {amount} và chưa gắn với chứng từ trả lại hàng mua nào. Hãy kiểm tra xem đó có phải khoản hoàn này không.',
    'refundCheck.left': 'Còn {left} chưa gắn.',
    'refundCheck.sameAmount': '{doc} ngày {date} đã hoàn tiền cho {note} với đúng số tiền này, {amount}. Hãy kiểm tra xem đây có phải cùng một khoản không.',
    'refundCheck.unposted.customer': 'Có một khoản hoàn tiền khác cho {party} {state}: {doc} ngày {date}, {amount}. Hãy kiểm tra xem có phải cùng một khoản không.',
    'refundCheck.unposted.supplier': 'Có một khoản hoàn tiền khác từ {party} {state}: {doc} ngày {date}, {amount}. Hãy kiểm tra xem có phải cùng một khoản không.',
    'refundCheck.unpostedTie.customer': 'Có một bút toán khác gắn khoản hoàn tiền cho {party} {state}: {doc} ngày {date}, {amount}. Hãy kiểm tra xem có phải cho cùng một khoản không.',
    'refundCheck.unpostedTie.supplier': 'Có một bút toán khác gắn khoản hoàn tiền từ {party} {state}: {doc} ngày {date}, {amount}. Hãy kiểm tra xem có phải cho cùng một khoản không.',
    'refundCheck.state.drafted': 'cũng đang là bản nháp',
    'refundCheck.state.waiting': 'cũng đang chờ duyệt',
    'refundCheck.state.approved': 'đã được duyệt, chưa ghi sổ',
    'refundCheck.state.inBatch': 'cũng nằm trong lô này',
    'refundCheck.toRefund.customer': 'Khoản chi này không ghi chứng từ trả lại nào. Còn phải hoàn cho {party}: {notes}.',
    'refundCheck.toRefund.supplier': 'Khoản thu này không ghi chứng từ trả lại hàng mua nào. Còn được {party} trả lại: {notes}.',
    'refundCheck.noneToRefund.customer': 'Khoản chi này không ghi chứng từ trả lại nào, và {party} không còn chứng từ nào phải hoàn tiền.',
    'refundCheck.noneToRefund.supplier': 'Khoản thu này không ghi chứng từ trả lại hàng mua nào, và {party} không còn phải trả lại khoản nào.',
    'refundCheck.unexplained.customer': 'Tài khoản vẫn còn phải trả {party} {owed}. Hãy kiểm tra xem {doc} có phải chi cho việc khác không, chẳng hạn trả lại tiền đặt cọc.',
    'refundCheck.unexplained.supplier': 'Tài khoản cho thấy {party} vẫn còn phải trả bạn {owed}. Hãy kiểm tra xem {doc} có phải thu cho việc khác không, chẳng hạn tiền đặt cọc được trả lại.',
    'refundCheck.tie': 'Không có tiền nào được chuyển. {doc} ngày {date} là khoản hoàn tiền của {note}.',
    'refundCheck.heldTax': 'Bút toán này kết chuyển {amount} tiền thuế chờ thanh toán vào ngày {date}, thay vì ngày {due} là ngày đến hạn. Nếu đã nộp tờ khai thuế của kỳ đó, hãy hỏi kế toán.',
    'refundCheck.withheldTax': 'Sau khoản này, chứng từ trả lại hàng mua còn {amount}. Đó có thể là thuế bạn đã khấu trừ của {party}. Đừng đòi họ và đừng xóa sổ số này: hãy hỏi kế toán.',
    'refundCheck.short.others': 'Có thể còn một khoản hoàn tiền khác của {party}.',
    'refundCheck.short.deposit': '{doc} có thể là cho việc khác, không phải khoản hoàn tiền của {party}.',
    'refundCheck.short.notes': 'Khoản này không ghi chứng từ trả lại nào, trong khi {party} còn chứng từ chưa hoàn tiền.',
    // #69 D1 (ui r124): an invoice's payments and credits, its history.
    'settle.title': 'Thanh toán và giảm trừ',
    'settle.titleNote': 'Đã trừ và đã hoàn lại',
    'settle.applied': 'Đã trừ {amount} vào',
    'settle.none': 'Chưa có khoản thanh toán hay giảm trừ nào.',
    'settle.noneNote': 'Chưa hoàn lại khoản nào.',
    'settle.col.date': 'Ngày',
    'settle.col.document': 'Chứng từ',
    'settle.col.how': 'Hình thức',
    'settle.col.amount': 'Số tiền',
    'settle.col.inCurrency': 'Bằng {currency}',
    'settle.kind.payment': 'Thanh toán',
    'settle.kind.creditNote': 'Giảm trừ',
    'settle.kind.journal': 'Bút toán',
    'settle.kind.revaluation': 'Đánh giá lại theo tỷ giá cuối kỳ',
    'settle.kind.loyalty': 'Điểm thưởng',
    'settle.owed': 'Còn phải thanh toán',
    'settle.owedBack': 'Còn phải hoàn lại',
    'settle.due': 'Hạn {date}',
    'settle.noTie':
      'Các dòng trên không cộng khớp với số còn phải thanh toán. Số hiển thị là số trên sổ: hãy kiểm tra hóa đơn trước khi dựa vào.',
    'settle.waiting': 'Chưa ghi sổ:',
    'settle.review.payment': 'Xem khoản thanh toán',
    'settle.review.creditNote': 'Xem chứng từ giảm trừ',
    'settle.review.journal': 'Xem bút toán',
    'settle.review.revaluation': 'Xem bút toán đánh giá lại',
    'settle.review.approval': 'Xem yêu cầu duyệt',
    'settle.waitingPending': 'Đang chờ bạn duyệt',
    'settle.waitingApproved': 'Đã duyệt: agent sẽ ghi sổ tiếp',
    'settle.waitingRejected': 'Bị từ chối',
    'settle.noApproval': 'Chưa có phê duyệt đang mở',
    'settle.seeApproval': 'Xem phê duyệt',
    'history.title': 'Lịch sử',
    'history.drafted': 'Lập nháp',
    'history.requested': 'Gửi duyệt',
    'history.requestedAgain': 'Xin duyệt lại',
    'history.approved': 'Đã duyệt',
    'history.rejected': 'Từ chối',
    'history.posted': 'Đã ghi sổ',
    'history.cancelled': 'Đã hủy',
    'history.confirmed': 'Đã xác nhận',
    'history.by': 'bởi {by}',
    'history.byUnknown': 'không ghi nhận người lập',
    'settle.overdue.other': 'Quá hạn {count} ngày',
    'bank.title': 'Ngân hàng',
    'bank.col.account': 'Tài khoản',
    'bank.col.ledger': 'Số dư sổ',
    'bank.col.ledger.owner': 'Theo sổ của bạn',
    'bank.col.statement': 'Số dư sao kê',
    'bank.col.state': 'Đối chiếu',
    'bank.col.description': 'Nội dung',
    'bank.col.in': 'Tiền vào',
    'bank.col.out': 'Tiền ra',
    'bank.col.match': 'Khớp với',
    'bank.differs': 'Chênh lệch {difference}',
    'bank.matches': 'Đối chiếu khớp',
    'bank.noStatement': 'Chưa có sao kê',
    'bank.noBalances': 'Sao kê nhập không có số dư',
    'bank.ledgerAt': 'Sổ ngày {date}: {balance}',
    'bank.drafted': 'nháp, chưa ghi sổ',
    'bank.unreconciledCount': 'Dòng sao kê chưa khớp: {count}',
    'bank.lines': 'Dòng sao kê: {account}',
    'bank.status.all': 'Tất cả',
    'bank.status.unreconciled': 'Chưa khớp',
    'bank.status.reconciled': 'Đã khớp',
    'bank.unmatched': 'Chưa khớp',
    'bank.reconciled': 'Đã khớp',
    'bank.pick': 'Chọn một tài khoản để xem dòng sao kê.',
    'cardClearing.title': 'Tiền thẻ đang chờ',
    'cardClearing.what': 'Doanh thu bằng thẻ nằm chờ trên tài khoản trung gian cho đến khi đơn vị xử lý thẻ chuyển tiền về ngân hàng. Trang này cho thấy số tiền còn đang chờ, và lập nháp khoản tiền về từ dòng sao kê ngân hàng ghi nhận nó.',
    'cardClearing.what.owner': 'Tiền bán hàng bằng thẻ nằm chờ ở đây cho đến khi đơn vị xử lý thẻ chuyển về ngân hàng. Trang này cho thấy số tiền còn đang chờ, và lập nháp khoản tiền về từ dòng sao kê ngân hàng ghi nhận nó.',
    'cardClearing.none': 'Chưa có phương thức thanh toán thẻ nào. Chủ sở hữu bật tài khoản trung gian thẻ trong Cài đặt.',
    'cardClearing.method': 'Phương thức thẻ',
    'cardClearing.pickMethod': 'Hãy chọn một phương thức thẻ.',
    'cardClearing.state.on': '{method} đang dùng tài khoản trung gian thẻ: tiền thẻ của nó chờ trên {account}.',
    'cardClearing.state.noAccount': '{method} không ghi vào tài khoản nào, nên chưa bật tài khoản trung gian thẻ cho nó.',
    'cardClearing.state.never': '{method} ghi vào {account}, không phải tài khoản trung gian: tài khoản trung gian thẻ chưa từng được bật cho nó.',
    'cardClearing.state.moved': '{method} hiện ghi vào {account}, không phải tài khoản trung gian {clearing} của nó: nó đã bị chuyển khỏi tài khoản trung gian thẻ.',
    'cardClearing.noneOn': 'Chưa có phương thức thẻ nào dùng tài khoản trung gian thẻ:',
    'cardClearing.turnOn': 'Chủ sở hữu bật tài khoản trung gian thẻ',
    'cardClearing.inSettings': 'trong Cài đặt.',
    'cardClearing.cardName': 'Thẻ',
    'cardClearing.cardNameBoth': 'Thẻ (Card)',
    'cardClearing.draftedHelp': 'Mỗi khoản được duyệt trên trang riêng của nó, rồi ghi sổ từ đó; trước khi ghi sổ, số tiền thẻ của nó vẫn được tính là đang chờ.',
    'cardClearing.asOf': 'Vào ngày',
    'cardClearing.on': '{method}: tiền thẻ trên {account}',
    'cardClearing.balance': 'Số dư ngày {date}',
    'cardClearing.available': 'Còn có thể chuyển về',
    'cardClearing.oldest': 'Khoản tiền thẻ cũ nhất còn đang chờ là từ ngày {date}: cách đây {days} ngày.',
    'cardClearing.nothingWaiting': 'Không có khoản nào đang chờ: tiền thẻ của mọi ngày đã được chuyển về.',
    'cardClearing.days': 'Các ngày còn tiền thẻ đang chờ, cũ nhất trước',
    'cardClearing.col.date': 'Ngày bán',
    'cardClearing.col.taken': 'Đã thu',
    'cardClearing.col.waiting': 'Còn đang chờ',
    'cardClearing.drafted': 'Khoản tiền về đã lập nháp, chưa ghi sổ',
    'cardClearing.draftedLine': 'ngày {date}: {gross}',
    'cardClearing.payout.title': 'Lập nháp khoản tiền về',
    'cardClearing.payout.what': 'Khi tiền của đơn vị xử lý thẻ về ngân hàng, hãy chọn dòng của nó trên sao kê. Khoản tiền về được lập nháp và chờ duyệt: không có gì được ghi sổ cho đến khi được duyệt.',
    'cardClearing.payout.bank': 'Tài khoản ngân hàng nhận tiền',
    'cardClearing.payout.pickBank': 'Chọn tài khoản ngân hàng',
    'cardClearing.payout.noBank': 'Không có tài khoản ngân hàng để chọn: tài khoản trung gian của phương thức thẻ không được đưa ra, vì khoản chi trả chuyển tiền từ đó vào ngân hàng. Agent của bạn thêm tài khoản ngân hàng mà đơn vị xử lý thẻ chuyển tiền vào.',
    'cardClearing.payout.line': 'Dòng của khoản tiền về trên sao kê',
    'cardClearing.payout.noLines': '{bank} không có dòng tiền vào nào chưa đối chiếu. Hãy nhập sao kê có khoản tiền về trước.',
    'cardClearing.payout.lineMissing': 'Hãy chọn dòng của khoản tiền về.',
    'cardClearing.payout.fees': 'Phí đơn vị xử lý thẻ đã trừ (không bắt buộc)',
    'cardClearing.payout.feesHelp': 'Số tiền trên dòng cộng phí được trừ khỏi tài khoản trung gian; phí được ghi vào tài khoản phí thẻ.',
    'cardClearing.payout.feesBad': 'Một số tiền, ví dụ 12.50.',
    'cardClearing.payout.remark': 'Ghi chú (không bắt buộc)',
    'cardClearing.payout.send': 'Lập nháp khoản tiền về',
    'cardClearing.payout.done': 'Đã lập nháp khoản tiền về {name} ngày {date}: {gross} trừ khỏi {account}, {net} vào {bank}, phí {fees}.',
    'cardClearing.payout.waits': 'Khoản này đang chờ duyệt với mã {id}; chưa có gì được ghi sổ.',
    'cardClearing.payout.open': 'Mở yêu cầu duyệt',
    'cardClearing.payout.second': 'Công ty này yêu cầu người duyệt thứ hai, nên một người khác với bạn sẽ quyết định.',
    'cardClearing.line.drafted': 'đã khớp với một bản nháp',
    'cardClearing.line.reconciled': 'đã đối chiếu',
    'cardClearing.refused.aboveClearing': 'Khoản tiền về {gross} ngày {date} lớn hơn số {account} còn có thể chuyển: {available}. Số dư là {balance}, và mức thấp nhất từ ngày {date} trở đi là {lowest}, vào ngày {lowestOn}. Không thể chuyển ra nhiều hơn số đã thu; hoàn tiền (chargeback) hay tiền giữ lại là một bút toán riêng. Không có gì được lập nháp.',
    'cardClearing.refused.aboveClearingDrafted': 'Khoản tiền về {gross} ngày {date} lớn hơn số {account} còn có thể chuyển: {available}. Số dư là {balance}, mức thấp nhất từ ngày {date} trở đi là {lowest}, vào ngày {lowestOn}, và {drafted} đã được lập nháp thành các khoản tiền về. Không thể chuyển ra nhiều hơn số đã thu; hoàn tiền (chargeback) hay tiền giữ lại là một bút toán riêng. Không có gì được lập nháp.',
    'cardClearing.refused.lineNotOpen': 'Dòng sao kê đó {status}: khoản tiền về chỉ được lập nháp từ dòng chưa đối chiếu. Không có gì được lập nháp.',
    'cardClearing.refused.notCard': '“{method}” không phải phương thức thẻ: Tiền mặt, Ngân hàng, Chuyển khoản và phương thức nhận tiền mặt không phải tiền thẻ. Để trống tên để dùng “Card”, hoặc đặt tên cho đơn vị xử lý thứ hai, ví dụ “Card (Processor B)”. Không có gì thay đổi.',
    'cardClearing.refused.methodInSession': 'Phương thức “{method}” có khoản thanh toán trong các ca bán hàng chưa ghi sổ: {sessions}. Hãy đóng và ghi sổ các ca đó trước, rồi bật tài khoản trung gian thẻ. Không có gì thay đổi.',
    'cardClearing.refused.tillOpen': 'Quầy bán hàng có ca {session} chưa ghi sổ. Hãy đóng và ghi sổ ca đó trước, rồi bật tài khoản trung gian thẻ. Không có gì thay đổi.',
    'cardClearing.refused.accountClosed': '{account} đã bị đóng, nên tiền thẻ không thể chờ trên tài khoản đó hay tài khoản con của nó. Hãy mở lại trong hệ thống tài khoản, hoặc hỏi kế toán. Không có gì thay đổi.',
    'cardClearing.refused.notClearing': '{account} đã có, nhưng tiền thẻ không thể chờ trên đó: tài khoản trung gian phải là tài khoản tài sản loại Ngân hàng và không phải tài khoản tổng hợp. Hãy sửa trong hệ thống tài khoản, hoặc hỏi kế toán. Không có gì thay đổi.',
    'cardClearing.refused.notFee': '{account} đã có, nhưng phí thẻ không thể ghi vào đó: tài khoản phí phải là tài khoản chi phí và không phải tài khoản tổng hợp. Hãy sửa trong hệ thống tài khoản, hoặc hỏi kế toán. Không có gì thay đổi.',
    'cardClearing.refused.parentHasPostings': 'Tài khoản trung gian thẻ nằm dưới {account}, nhưng tài khoản đó đã có bút toán riêng nên không thể có tài khoản con. Hãy hỏi kế toán nên để tiền thẻ ở đâu. Không có gì thay đổi.',
    'cardClearing.refused.parentIsClearing': '{account} được giữ là một tài khoản loại Ngân hàng nơi tiền thẻ được ghi, nên tài khoản của đơn vị xử lý thứ hai không thể nằm dưới nó. Hãy hỏi kế toán nên để tiền thẻ đó ở đâu. Không có gì thay đổi.',
    'cardClearing.refused.chartUnknown': 'Hệ thống tài khoản của công ty không có chỗ cho các tài khoản trung gian thẻ (nhóm tài khoản ngân hàng hoặc nhóm chi phí). Hãy hỏi kế toán. Không có gì thay đổi.',
    'cardClearing.settings.title': 'Tài khoản trung gian thẻ',
    'cardClearing.settings.what': 'Khi bật tài khoản trung gian thẻ, doanh thu bằng thẻ nằm chờ trên tài khoản trung gian cho đến khi tiền của đơn vị xử lý về ngân hàng, và phí được ghi vào tài khoản riêng. Chỉ chủ sở hữu bật, kèm lý do; việc này được ghi nhận. Không thể tắt tại đây.',
    'cardClearing.settings.noMethods': 'Chưa có phương thức thẻ nào.',
    'cardClearing.settings.page': 'Xem tiền thẻ đang chờ',
    'cardClearing.settings.method': 'Phương thức thẻ (không bắt buộc)',
    'cardClearing.settings.methodHelp': 'Để trống để dùng “Card”. Chỉ đặt tên khác cho đơn vị xử lý thẻ thứ hai, ví dụ “Card (Processor B)”.',
    'cardClearing.settings.save': 'Bật tài khoản trung gian thẻ',
    'cardClearing.settings.done': 'Đã bật tài khoản trung gian thẻ cho “{method}”: doanh thu thẻ chờ trên {clearing} cho đến khi đơn vị xử lý chuyển tiền, và phí ghi vào {fees}.',
    'cardClearing.settings.made': 'Đã tạo {account}.',
    'cardClearing.settings.used': '{account} đã có sẵn và được dùng.',
    'cardClearing.settings.itself': '{clearing} đã là loại Ngân hàng, nên chính nó là tài khoản trung gian; không tạo tài khoản con.',
    'cardClearing.settings.heading': '{group} chưa có bút toán riêng, nên giờ là tài khoản tổng hợp, với {clearing} bên dưới.',
    'cardClearing.settings.methodMade': 'Đã tạo phương thức “{method}”.',
    'cardClearing.settings.methodElsewhere': '“{method}” ghi vào {account} và được giữ nguyên, nên doanh thu thẻ của nó không chờ trên {clearing}. Để ghi vào {clearing}, hãy nhờ agent chuyển “{method}” sang đó.',
    'cardClearing.settings.noAccount': 'không có tài khoản',
    'cardClearing.settings.nonprofit': 'Phí trên các khoản quyên góp có thể là chi phí gây quỹ: người lập tờ khai có thể phân loại lại từ {fees} cho Mẫu 990.',
    'cardClearing.settings.before': 'Tiền thẻ trước đây vẫn nằm trên tài khoản đã ghi; muốn chuyển thì lập một bút toán.',
    'bank.truncated': 'Chỉ hiển thị {shown} dòng đầu trong {total} dòng.',
    'bank.lineCount.other': '{count} dòng',
    'bank.noAccounts': 'Chưa có tài khoản ngân hàng nào',
    'bank.noAccountsHelp':
      'Tài khoản ngân hàng sẽ hiện ở đây khi agent của bạn thêm nó vào hệ thống tài khoản.',
    'bank.empty.all': 'Tài khoản này chưa có dòng sao kê nào',
    'bank.empty.unreconciled': 'Mọi dòng sao kê của tài khoản này đã khớp',
    'bank.empty.reconciled': 'Tài khoản này chưa có dòng nào đã khớp',
    // issue 109 (ui r141): the VAT return 01/GTGT page.
    'nav.revenueTax': 'Thuế trên doanh thu',
    'nav.vatReturn': 'Tờ khai thuế GTGT',
    'nav.gstF5': 'Tờ khai GST F5',
    'nav.einvoices': 'Hóa đơn điện tử',
    'einv.state.notYet': 'Chưa phát hành',
    'einv.stateHelp.notSent': 'Đã duyệt và ghi sổ, nhưng chưa gửi tới nhà cung cấp:',
    'einv.refusedTodoReader': 'Chủ sở hữu có thể thử lại, hoặc hủy hóa đơn trong sổ và lập lại.',
    'einv.unknownCause.timeout': 'Nhà cung cấp không phản hồi kịp thời.',
    'einv.unknownCause.unreachable': 'Pacioli không kết nối được tới nhà cung cấp.',
    'einv.unknownCause.interrupted': 'Pacioli bị dừng khi đang gửi.',
    'einv.unknownCause.lookupNone': 'Nhà cung cấp báo đã có hóa đơn này, nhưng khi hỏi lại thì không tìm thấy.',
    'einv.unknownCause.oddAnswer': 'Phản hồi của nhà cung cấp không cho biết đã phát hành hay bị từ chối.',
    'einv.unknownCause.unclear': 'Pacioli không xác định được nhà cung cấp đã xử lý thế nào.',
    'einv.unknownTodoReader': 'Khi chủ sở hữu thử lại, Pacioli hỏi nhà cung cấp trước xem đã có hóa đơn này chưa, và chỉ gửi nếu chưa có: hóa đơn không bao giờ bị phát hành hai lần.',
    'einv.retry.done.issued': 'Đã thử lại: đã phát hành.',
    'einv.retry.done.refused': 'Đã thử lại: lại bị từ chối; xem phản hồi của nhà cung cấp.',
    'einv.retry.done.unknown': 'Đã thử lại: nhà cung cấp vẫn chưa phản hồi. Hãy thử lại sau.',
    'einv.retry.done.queued': 'Đã đưa vào hàng chờ lần nữa: sẽ được gửi tới nhà cung cấp trong vòng một phút.',
    'einv.retry.done.sending': 'Đang gửi tới nhà cung cấp. Trang này sẽ đọc lại sau giây lát.',
    'einv.retry.done.still': 'Vẫn đang gửi. Trang này đã ngừng tự đọc lại: hãy tải lại sau một phút để xem kết quả.',
    'einv.noneForDates': 'Không có hóa đơn điện tử nào trong khoảng ngày này.',
    'einv.card.refused': 'Nhà cung cấp đã từ chối: mở ra để xem lý do.',
    'einv.card.unknown': 'Nhà cung cấp chưa phản hồi: mở ra để xem bước tiếp theo.',
    'einv.card.refusedCancelled': 'Bị từ chối, sau đó đã hủy trong sổ: không cần làm gì.',
    'einv.card.unknownCancelled': 'Nhà cung cấp chưa phản hồi, sau đó đã hủy trong sổ: không cần làm gì.',
    'einv.card.why': 'Xem lý do',
    'credentials.read.einvoice': 'Hóa đơn điện tử, {invoice}',
    'einv.title': 'Hóa đơn điện tử',
    'einv.heading': 'Hóa đơn điện tử của',
    'einv.back': 'Tất cả hóa đơn điện tử',
    'einv.off': 'Pacioli chưa phát hành hóa đơn điện tử cho công ty này: hãy tiếp tục phát hành trên phần mềm của nhà cung cấp.',
    'einv.settings': 'Phát hành qua {provider}, mẫu số {template}, ký hiệu {series} (hóa đơn lập năm {year} in {symbol}), cho hóa đơn bán hàng lập từ ngày {from}.',
    'einv.settingsNoSymbol': 'Phát hành qua {provider}, mẫu số {template}, ký hiệu {series}, cho hóa đơn bán hàng lập từ ngày {from}.',
    'einv.symbolIssue.templateMissing': 'Chưa có ký hiệu mẫu số, nên Pacioli không xác định được ký hiệu in trên hóa đơn (Thông tư 91/2026 Điều 4).',
    'einv.symbolIssue.template': 'Ký hiệu mẫu số không phải một chữ số từ 1 đến 9, nên Pacioli không xác định được ký hiệu in trên hóa đơn (Thông tư 91/2026 Điều 4).',
    'einv.symbolIssue.templateDigit': 'Ký hiệu hóa đơn bắt đầu bằng một chữ số khác với ký hiệu mẫu số: ký hiệu gồm mẫu số một chữ số, rồi ký hiệu kèm năm của từng hóa đơn (Thông tư 91/2026 Điều 4), nên một trong hai bị sai.',
    'einv.symbolIssue.seriesLength': 'Ký hiệu hóa đơn không phải bốn ký tự không kèm năm, cũng không phải sáu ký tự có hai chữ số năm sau chữ cái đầu, nên Pacioli không xác định được ký hiệu in trên hóa đơn (Thông tư 91/2026 Điều 4 và Phụ lục I).',
    'einv.symbolFault.templateMissing': 'Chưa có ký hiệu mẫu số',
    'einv.symbolFault.template': 'Ký hiệu mẫu số không phải một chữ số từ 1 đến 9',
    'einv.symbolIssue.both': '{template} và ký hiệu hóa đơn không phải bốn ký tự không kèm năm, cũng không phải sáu ký tự có hai chữ số năm sau chữ cái đầu, nên Pacioli không xác định được ký hiệu in trên hóa đơn (Thông tư 91/2026 Điều 4 và Phụ lục I).',
    'einv.symbolCheck': 'Hãy kiểm tra mẫu số và ký hiệu với nhà cung cấp trước khi duyệt hóa đơn. Chủ sở hữu nhập chúng trong Cài đặt.',
    'einv.symbolCheckOwnerLink': 'Nhập chúng trong Cài đặt.',
    'einv.noSymbol.series': 'Chưa phát hành: khi được duyệt, chưa nhập ký hiệu hóa đơn điện tử, nên không có ký hiệu ({rule}). Nhập ký hiệu bây giờ không thay đổi chứng từ này: nó đã được duyệt khi chưa có ký hiệu, nên không thể phát hành.',
    'einv.noSymbol.template': 'Chưa phát hành: khi được duyệt, chưa nhập mẫu số hóa đơn điện tử, nên không có ký hiệu ({rule}). Nhập mẫu số bây giờ không thay đổi chứng từ này: nó đã được duyệt khi chưa có mẫu số, nên không thể phát hành.',
    'einv.noSymbol.both': 'Chưa phát hành: khi được duyệt, chưa nhập mẫu số và ký hiệu hóa đơn điện tử, nên không có ký hiệu ({rule}). Nhập chúng bây giờ không thay đổi chứng từ này: nó đã được duyệt khi chưa có chúng, nên không thể phát hành.',
    'einv.noSymbol.pair': 'Chưa phát hành: khi được duyệt, mẫu số và ký hiệu hóa đơn điện tử không tạo thành ký hiệu ({rule}): {faults}. Sửa chúng bây giờ không thay đổi chứng từ này: nó đã được duyệt với chúng, nên không thể phát hành.',
    'einv.noSymbol.pairNamed': 'Chưa phát hành: khi được duyệt, mẫu số {template} và ký hiệu {series} không tạo thành ký hiệu ({rule}): {faults}. Sửa chúng bây giờ không thay đổi chứng từ này: nó đã được duyệt với chúng, nên không thể phát hành.',
    'einv.noSymbol.pairSigned': 'Chưa phát hành: hóa đơn đã được duyệt với ký hiệu {symbol}, và kiểm tra hiện nay không chấp nhận ký hiệu này: {faults}. Hóa đơn sẽ không được gửi với ký hiệu đó.',
    'einv.noSymbol.fault.template': 'mẫu số không phải một chữ số từ 1 đến 9',
    'einv.noSymbol.fault.templateDigit': 'ký hiệu bắt đầu bằng một chữ số khác với mẫu số',
    'einv.noSymbol.fault.seriesLength': 'ký hiệu không phải bốn ký tự không kèm năm, cũng không phải sáu ký tự có hai chữ số năm sau chữ cái đầu',
    'einv.noSymbol.fault.seriesFirst': 'ký hiệu không bắt đầu bằng C hoặc K',
    'einv.noSymbol.fault.seriesKind': 'chữ cái sau năm không phải một trong T, D, L, M, N, B, G, H, X, F',
    'einv.noSymbol.fault.seriesLetters': 'hai ký tự cuối của ký hiệu không phải chữ cái',
    'einv.noSymbol.wayOut': 'Để phát hành: chủ sở hữu {fix} {settings}; sau đó {redo}.',
    'einv.noSymbol.wayOutNoSettings': 'Để phát hành: {redo}.',
    'einv.noSymbol.fix.series': 'nhập ký hiệu',
    'einv.noSymbol.fix.template': 'nhập mẫu số',
    'einv.noSymbol.fix.both': 'nhập cả hai',
    'einv.noSymbol.fix.pair': 'sửa chúng',
    'einv.noSymbol.inSettings': 'trong Cài đặt',
    'einv.noSymbol.now.series': 'Ký hiệu nay đã được nhập (hóa đơn lập năm {year} in {symbol}).',
    'einv.noSymbol.now.template': 'Mẫu số nay đã được nhập (hóa đơn lập năm {year} in {symbol}).',
    'einv.noSymbol.now.both': 'Mẫu số và ký hiệu nay đã được nhập (hóa đơn lập năm {year} in {symbol}).',
    'einv.noSymbol.now.pair': 'Mẫu số và ký hiệu nay đã tạo thành ký hiệu (hóa đơn lập năm {year} in {symbol}).',
    'einv.noSymbol.redo': 'hóa đơn này được hủy (chưa có gì được phát hành) và một hóa đơn mới được lập thay thế, cả hai đều để chủ sở hữu duyệt',
    'einv.noSymbol.redoCreditNote': 'hóa đơn điều chỉnh này được hủy (chưa có gì được phát hành; hóa đơn điện tử của hóa đơn gốc vẫn đã phát hành) và một hóa đơn điều chỉnh mới được lập cho hóa đơn gốc, cả hai đều để chủ sở hữu duyệt',
    'einv.noSymbol.stale': 'Các hóa đơn đã duyệt nhưng chưa ghi sổ sẽ hết hiệu lực khi mẫu số hoặc ký hiệu thay đổi, và cần được duyệt lại.',
    'einv.noSymbol.seriesYear': 'Chưa phát hành: khi được duyệt, ký hiệu là {series}, chỉ năm {named}, nhưng chứng từ lập năm {year}, nên không có ký hiệu cho năm của nó ({rule}). Không cần sửa gì trong Cài đặt: ký hiệu nay được lưu không kèm năm.',
    'einv.noSymbol.seriesYearPlain': 'Chưa phát hành: khi được duyệt, ký hiệu chỉ một năm khác với năm của ngày chứng từ, nên không có ký hiệu cho năm của nó ({rule}). Không cần sửa gì trong Cài đặt: ký hiệu nay được lưu không kèm năm.',
    'einv.noSymbol.next': 'Ký hiệu của hóa đơn mới lấy từ Cài đặt: {symbol} cho ngày trong năm {year}.',
    'einv.noSymbol.nextCreditNote': 'Ký hiệu của hóa đơn điều chỉnh mới lấy từ Cài đặt: {symbol} cho ngày trong năm {year}.',
    'einvSettings.title': 'Hóa đơn điện tử (Việt Nam)',
    'einvSettings.open': 'Đổi mẫu số hoặc ký hiệu…',
    'einvSettings.read.none': 'Chưa có mẫu số hay ký hiệu. Nếu bạn phát hành hóa đơn điện tử, nhà cung cấp sẽ cấp chúng: hãy nhập ở đây trước khi bắt đầu.',
    'einvSettings.read.noneOn': 'Chưa có mẫu số hay ký hiệu. Hóa đơn điện tử đang bật, nhưng chưa thể phát hành hóa đơn cho đến khi nhập chúng.',
    'einvSettings.read.templateOnly': 'Mẫu số {template}, chưa có ký hiệu: hóa đơn chưa in được ký hiệu cho đến khi nhập ký hiệu.',
    'einvSettings.read.templateOnlyOn': 'Mẫu số {template}, chưa có ký hiệu. Hóa đơn điện tử đang bật, nhưng chưa thể phát hành hóa đơn cho đến khi nhập ký hiệu.',
    'einvSettings.read.seriesOnly': 'Ký hiệu {series}, chưa có mẫu số: hóa đơn chưa in được ký hiệu cho đến khi nhập mẫu số.',
    'einvSettings.read.seriesOnlyOn': 'Ký hiệu {series}, chưa có mẫu số. Hóa đơn điện tử đang bật, nhưng chưa thể phát hành hóa đơn cho đến khi nhập mẫu số.',
    'einvSettings.read.pair': 'Mẫu số {template}, ký hiệu {series}: hóa đơn in {symbol}.',
    'einvSettings.read.pairYear': 'Mẫu số {template}, ký hiệu {series}: hóa đơn lập năm {year} in {symbol}.',
    'einvSettings.read.pairYearNext': 'Mẫu số {template}, ký hiệu {series}: hóa đơn lập năm {year} in {symbol}; từ ngày 1 tháng 1, {next}.',
    'einvSettings.read.stored': 'Mẫu số {template}, ký hiệu {series}.',
    'einvSettings.read.hasYearRead': 'Ký hiệu đang được lưu là {stored}, có kèm năm. Pacioli nay lấy năm theo ngày của từng hóa đơn, nên đọc là {read}. Lưu tại đây sẽ lưu {read}.',
    'einvSettings.read.hasYearPlain': 'Ký hiệu đang được lưu là {stored}, có kèm năm. Pacioli nay lấy năm theo ngày của từng hóa đơn. Lưu tại đây sẽ lưu ký hiệu không kèm năm.',
    'einvSettings.read.on': 'Hóa đơn điện tử đang bật.',
    'einvSettings.read.onBroken': 'Hóa đơn điện tử đang bật, nhưng chưa thể phát hành hóa đơn cho đến khi sửa mẫu số và ký hiệu.',
    'einvSettings.read.off': 'Hóa đơn điện tử chưa bật. Nhà cung cấp và ngày bắt đầu được thiết lập cùng nhà cung cấp, không phải ở đây.',
    'einvSettings.onChange': 'Hóa đơn điện tử đang bật. Hóa đơn bán hàng ghi sổ từ nay in mẫu số và ký hiệu mới, kèm năm của chính hóa đơn. Hóa đơn đã ghi sổ giữ {now}, kể cả hóa đơn còn chờ phát hành. Hóa đơn đã duyệt nhưng chưa ghi sổ nhận ký hiệu mới và phải được duyệt lại trước khi ghi sổ.',
    'einvSettings.onChangeFirst': 'Hóa đơn điện tử đang bật. Hóa đơn bán hàng ghi sổ từ nay in mẫu số và ký hiệu mới, kèm năm của chính hóa đơn. Hóa đơn đã duyệt nhưng chưa ghi sổ nhận ký hiệu mới và phải được duyệt lại trước khi ghi sổ.',
    'einvSettings.heldStay': 'Hóa đơn đã ghi sổ khi chưa có ký hiệu không được phát hành nhờ thay đổi này: trang Hóa đơn điện tử liệt kê chúng, kèm việc cần làm.',
    'einvSettings.fault.template': 'Mẫu số là một chữ số từ 1 đến 9; “{template}” thì không phải.',
    'einvSettings.fault.seriesLength': 'Ký hiệu gồm bốn ký tự không kèm năm, ví dụ CTAA, hoặc sáu ký tự có hai chữ số năm sau chữ cái đầu, ví dụ C26TAA; “{series}” không phải cả hai dạng này.',
    'einvSettings.fault.templateDigit': 'Ký hiệu “{series}” bắt đầu bằng {digit}, nhưng mẫu số là {template}. Hãy nhập ký hiệu không kèm mẫu số và năm (ví dụ CTAA), hoặc kiểm tra cả hai với nhà cung cấp.',
    'einvSettings.form.template': 'Mẫu số',
    'einvSettings.form.templateHelp': 'Một chữ số từ 1 đến 9, theo nhà cung cấp.',
    'einvSettings.form.series': 'Ký hiệu (không kèm năm)',
    'einvSettings.form.seriesHelp': 'Theo nhà cung cấp, không kèm năm: ví dụ CTAA. Nhập kèm năm (C26TAA hoặc 1C26TAA) thì được lưu là CTAA. Mỗi hóa đơn in mẫu số, rồi ký hiệu kèm năm của chính hóa đơn: 1C26TAA năm 2026, 1C27TAA năm 2027.',
    'einvSettings.form.clearOff': 'Để trống cả hai để xóa.',
    'einvSettings.form.bothNeededOn': 'Khi hóa đơn điện tử đang bật, cần có cả hai.',
    'einvSettings.form.save': 'Lưu mẫu số và ký hiệu',
    'einvSettings.form.cancel': 'Hủy',
    'einvSettings.saved.off': 'Đã lưu: mẫu số {template}, ký hiệu {series}; hóa đơn lập năm {year} in {symbol}. Đã ghi nhận: {id}.',
    'einvSettings.saved.on': 'Đã lưu: mẫu số {template}, ký hiệu {series}. Hóa đơn bán hàng ghi sổ từ nay và lập năm {year} in {symbol}. Đã ghi nhận: {id}.',
    'einvSettings.saved.storedAs': 'Đã lưu: mẫu số {template}, ký hiệu lưu là {stored}, không kèm năm; mỗi hóa đơn tự thêm năm của mình ({symbol} năm {year}). Đã ghi nhận: {id}.',
    'einvSettings.saved.cleared': 'Đã xóa mẫu số và ký hiệu: hóa đơn không in ký hiệu cho đến khi nhập lại. Đã ghi nhận: {id}.',
    'einvSettings.saved.templateOnly': 'Đã lưu: mẫu số {template}, không có ký hiệu: hóa đơn không in ký hiệu cho đến khi nhập ký hiệu. Đã ghi nhận: {id}.',
    'einvSettings.saved.seriesOnly': 'Đã lưu: ký hiệu {series}, không có mẫu số: hóa đơn không in ký hiệu cho đến khi nhập mẫu số. Đã ghi nhận: {id}.',
    'einvSettings.refused.templateMissing': 'Không thể để trống mẫu số khi hóa đơn điện tử đang bật. Mẫu số là một chữ số từ 1 đến 9, do nhà cung cấp cấp.',
    'einvSettings.refused.seriesMissing': 'Không thể để trống ký hiệu khi hóa đơn điện tử đang bật. Hãy nhập ký hiệu do nhà cung cấp cấp, không kèm năm, ví dụ CTAA.',
    'einvSettings.refused.bothMissing': 'Không thể để trống mẫu số và ký hiệu khi hóa đơn điện tử đang bật. Hãy nhập mẫu số một chữ số và ký hiệu không kèm năm, ví dụ 1 và CTAA.',
    'einvSettings.refused.templateInvalid': 'Mẫu số là một chữ số từ 1 đến 9; “{template}” thì không phải.',
    'einvSettings.refused.templateDigit': 'Ký hiệu “{series}” bắt đầu bằng {digit}, nhưng mẫu số là {template}. Hãy nhập ký hiệu không kèm mẫu số và năm (ví dụ CTAA), hoặc kiểm tra cả hai với nhà cung cấp.',
    'einvSettings.refused.seriesLength': 'Ký hiệu gồm bốn ký tự không kèm năm, ví dụ CTAA, hoặc sáu ký tự có hai chữ số năm sau chữ cái đầu, ví dụ C26TAA (được lưu là CTAA); “{series}” không phải cả hai dạng này.',
    'einvSettings.refused.copySeries': 'Hãy sao chép ký hiệu từ nhà cung cấp.',
    'einvSettings.refused.notAvailable': 'Thiết lập hóa đơn điện tử dành cho công ty tại Việt Nam.',
    'einvSettings.refused.nothing': 'Chưa có gì được lưu.',
    'einvSettings.series.first': 'Ký hiệu bắt đầu bằng C hoặc K: C cho hóa đơn có mã của cơ quan thuế, K cho hóa đơn không có mã.',
    'einvSettings.series.firstIs': '“{series}” bắt đầu bằng {letter}.',
    'einvSettings.series.kind': 'Chữ cái sau năm là loại hóa đơn, một trong T, D, L, M, N, B, G, H, X, F.',
    'einvSettings.series.kindIs': '“{series}” có {letter}.',
    'einvSettings.series.kindIsSecond': '“{series}” có {letter}, chữ cái thứ hai.',
    'einvSettings.series.letters': 'Hai ký tự cuối là chữ cái do người bán tự chọn (YY khi không cần).',
    'einvSettings.series.lettersIs': '“{series}” kết thúc bằng {letter}.',
    'einvSettings.series.cite': '(Thông tư 91/2026 Điều 4 và Phụ lục I)',
    'einvSettings.preview.storedAsYear': 'Sẽ được lưu là {stored}, không kèm năm: mỗi hóa đơn tự thêm năm của nó.',
    'einvSettings.preview.storedAs': 'Sẽ được lưu là {stored}.',
    'einvSettings.preview.refused': 'Lưu cặp này sẽ bị từ chối.',
    'einvSettings.preview.same': 'Đó là mẫu số và ký hiệu đã lưu ({template} và {series}): lưu sẽ không thay đổi gì.',
    'einvSettings.preview.symbol': 'Hóa đơn lập trong năm {year} sẽ mang ký hiệu {symbol}.',
    'einvSettings.preview.symbolNext': 'Hóa đơn lập trong năm {year} sẽ mang ký hiệu {symbol}; từ ngày 1 tháng 1: {next}.',
    'einvSettings.preview.readSame': 'Đã lưu là {stored}, đọc là {read}: hóa đơn đã mang ký hiệu {symbol}. Lưu sẽ ghi {read} và không đổi ký hiệu in trên hóa đơn.',
    'einvSettings.preview.noSeries': 'Chưa có ký hiệu: hóa đơn không mang ký hiệu cho đến khi có.',
    'einvSettings.preview.noTemplate': 'Chưa có mẫu số: hóa đơn không mang ký hiệu cho đến khi có.',
    'einvSettings.preview.nothingYet': 'Chưa có gì được lưu.',
    // issue 120 SG5: a Singapore company's UEN and GST registration number.
    'sgIds.title': 'UEN và số đăng ký GST (Singapore)',
    'sgIds.uen': 'UEN',
    'sgIds.uenHelp':
      'Mã số định danh đơn vị (Unique Entity Number) của công ty, do ACRA cấp.',
    'sgIds.gst': 'Số đăng ký GST',
    'sgIds.gstHelp':
      'Thường trùng với UEN. Để trống nếu công ty không đăng ký GST.',
    'sgIds.warn.SG_UEN_SHAPE':
      'Đã lưu, nhưng giá trị này không giống một UEN: UEN gồm 9 hoặc 10 chữ cái và chữ số, kết thúc bằng một chữ cái, chẳng hạn 201888888A. Hãy đối chiếu với hồ sơ ACRA BizFile của công ty.',
    'sgIds.warn.SG_GST_NUMBER_SHAPE':
      'Đã lưu, nhưng giá trị này không giống một số đăng ký GST: số này thường là UEN của công ty, hoặc một số như M21234567K. Hãy đối chiếu với thư đăng ký GST của công ty.',
    // issue 120 sweep-3b (Product/UX g3 S10e): a stored value's warning, at
    // any time; "Đã lưu, nhưng" follows a save only.
    'sgIds.warnStored.SG_UEN_SHAPE':
      'Giá trị này không giống một UEN: UEN gồm 9 hoặc 10 chữ cái và chữ số, kết thúc bằng một chữ cái, chẳng hạn 201888888A. Hãy đối chiếu với hồ sơ ACRA BizFile của công ty.',
    'sgIds.warnStored.SG_GST_NUMBER_SHAPE':
      'Giá trị này không giống một số đăng ký GST: số này thường là UEN của công ty, hoặc một số như M21234567K. Hãy đối chiếu với thư đăng ký GST của công ty.',
    'sgIds.save': 'Lưu',
    'sgIds.saved': 'Đã lưu. Đã ghi nhận: {id}.',
    'sgIds.unchanged': 'Không có gì thay đổi: đây là các số đã lưu.',
    'sgIds.notSet': 'Chưa nhập',
    // issue 120, the sweep after SG5 (Product/UX): a field of only dashes or
    // spaces, and the Settings log row.
    'sgIds.blankUen':
      'Nhập UEN, ví dụ 201888888A, hoặc để trống ô này để xoá.',
    'sgIds.blankGst':
      'Nhập số đăng ký GST, ví dụ M21234567K, hoặc để trống ô này để xoá.',
    'sgIds.log.change': '{what}: {before} → {after}',
    'sgIds.log.noChange': 'UEN và số đăng ký GST: không thay đổi',
    'sgGst.option': '{code} - {desc}',
    'sgGst.desc.SR': 'Hàng hóa, dịch vụ bán ra chịu thuế suất tiêu chuẩn (9%)',
    'sgGst.desc.ZR': 'Hàng hóa, dịch vụ bán ra chịu thuế suất 0%',
    'sgGst.desc.ES33': 'Hàng hóa, dịch vụ bán ra được miễn thuế theo Điều 33',
    'sgGst.desc.ESN33': 'Hàng hóa, dịch vụ bán ra được miễn thuế không theo Điều 33',
    'sgGst.desc.OS': 'Hàng hóa, dịch vụ bán ra ngoài phạm vi GST',
    'sgGst.desc.TX': 'Hàng hóa, dịch vụ mua vào chịu thuế suất tiêu chuẩn (9%), dùng cho hoạt động chịu thuế',
    'sgGst.desc.ZP': 'Hàng hóa, dịch vụ mua vào chịu thuế suất 0% từ nhà cung cấp đã đăng ký GST',
    'sgGst.desc.EP': 'Hàng hóa, dịch vụ mua vào được miễn thuế',
    'sgGst.desc.OP': 'Hàng hóa, dịch vụ mua vào ngoài phạm vi GST',
    'sgGst.desc.NR': 'Mua từ nhà cung cấp chưa đăng ký GST',
    'sgGst.desc.SRLVG': 'Hàng nhập khẩu giá trị thấp bán cho khách hàng chưa đăng ký GST (9%)',
    'sgGst.desc.SRCA-S': 'Hàng thuộc diện bên mua kê khai: bên mua hạch toán GST',
    'sgGst.desc.ME': 'Hàng nhập khẩu được tạm hoãn GST (chương trình MES hoặc chương trình được phê duyệt khác)',
    'sgGst.desc.TXCA':
      'Hàng mua thuộc diện bên mua kê khai: bạn hạch toán GST rồi khấu trừ lại (9%)',
    'sgGst.desc.TXRC-TS':
      'Dịch vụ nhập khẩu và hàng giá trị thấp theo cơ chế người mua tự tính thuế: bạn hạch toán GST rồi khấu trừ lại (9%)',
    'sgGst.refuse.otherSide.sale': '{code} là mã dành cho hàng mua vào. Trên hóa đơn bán, hãy dùng SR, ZR, ES33, ESN33, OS, SRLVG hoặc SRCA-S. Chưa lưu gì.',
    'sgGst.refuse.otherSide.purchase':
      '{code} là mã dành cho hàng bán ra. Trên hóa đơn mua, hãy dùng TX, ZP, EP, OP, NR, ME, TXCA hoặc TXRC-TS. Chưa lưu gì.',
    'sgGst.refuse.notRegisteredTwoSided':
      '{code} dành cho doanh nghiệp đã đăng ký GST: bạn hạch toán GST rồi khấu trừ lại. Công ty này chưa có số đăng ký GST trong Cài đặt: hãy thêm số trước nếu công ty đã đăng ký GST, hoặc bỏ trống mã GST của dòng này. Chưa lưu gì.',
    'sgGst.refuse.notRegistered': '{code} có tính GST, nhưng công ty này chưa có số đăng ký GST trong Cài đặt. Hãy bỏ trống mã GST của dòng này, hoặc thêm số đăng ký trong Cài đặt nếu công ty đã đăng ký GST. Chưa lưu gì.',
    'einv.symbolCheckOwner': 'Hãy kiểm tra mẫu số và ký hiệu với nhà cung cấp trước khi duyệt hóa đơn.',
    'einv.sandbox': 'Đây là tài khoản thử nghiệm của nhà cung cấp: không hóa đơn nào phát hành ở đây là hóa đơn thật.',
    'einv.counts': 'Hóa đơn điện tử theo trạng thái',
    'einv.all': 'Tất cả',
    'einv.from': 'Từ ngày',
    'einv.to': 'Đến ngày',
    'einv.fromAfterTo': '"Đến ngày" trước "Từ ngày".',
    'einv.none': 'Chưa có hóa đơn bán hàng nào có hóa đơn điện tử.',
    'einv.noneInState': 'Không có hóa đơn điện tử nào ở trạng thái này trong khoảng ngày đã chọn.',
    'einv.truncated': 'Đang hiển thị {shown} hóa đơn đầu tiên trên tổng số {total}. Thu hẹp khoảng ngày để xem phần còn lại.',
    'einv.missing': 'Hóa đơn bán hàng không có trong danh sách là hóa đơn Pacioli không phát hành: bản nháp, hóa đơn đã hủy, hóa đơn điều chỉnh giảm, bán tại quầy, lập trước ngày bắt đầu dùng hóa đơn điện tử, được duyệt trước khi áp dụng hóa đơn điện tử, hoặc đã phát hành ở nơi khác. Trang của hóa đơn đó ghi rõ lý do.',
    'einv.col.invoice': 'Hóa đơn',
    'einv.col.date': 'Ngày',
    'einv.col.customer': 'Khách hàng',
    'einv.col.total': 'Tổng tiền',
    'einv.col.state': 'Trạng thái',
    'einv.state.issued': 'Đã phát hành',
    'einv.state.awaiting-code': 'Đã phát hành, chờ mã của cơ quan thuế',
    'einv.state.queued': 'Đang chờ gửi',
    'einv.state.sending': 'Đang gửi',
    'einv.state.refused': 'Bị từ chối',
    'einv.state.unknown': 'Chưa rõ kết quả',
    'einv.state.not-queued-yet': 'Sắp được gửi',
    'einv.state.not-issued': 'Không phát hành',
    'einv.stateHelp.issued': 'Nhà cung cấp đã phát hành, và cơ quan thuế đã cấp mã.',
    'einv.stateHelp.awaiting-code': 'Nhà cung cấp đã phát hành; mã của cơ quan thuế chưa về. Pacioli tự kiểm tra lại và không bao giờ gửi hai lần.',
    'einv.stateHelp.queued': 'Đã duyệt và ghi sổ; sẽ được gửi tới nhà cung cấp trong vòng một phút.',
    'einv.stateHelp.sending': 'Đang được gửi tới nhà cung cấp.',
    'einv.stateHelp.refused': 'Đã duyệt và ghi sổ, nhưng chưa phát hành: nhà cung cấp đã từ chối.',
    'einv.stateHelp.unknown': 'Đã duyệt và ghi sổ, nhưng Pacioli không biết nhà cung cấp đã phát hành hay chưa (không nhận được phản hồi). Hóa đơn không tự được gửi lại.',
    'einv.stateHelp.not-queued-yet': 'Đã duyệt và ghi sổ; lượt quét tiếp theo, trong vòng một phút, sẽ đưa vào hàng chờ.',
    'einv.stateHelp.not-issued': 'Pacioli không phát hành hóa đơn điện tử cho hóa đơn này.',
    'einv.reason.einvoicing-off': 'Công ty chưa bật hóa đơn điện tử.',
    'einv.reason.draft': 'Đây là bản nháp. Sau khi được duyệt và ghi sổ, hóa đơn sẽ được phát hành.',
    'einv.reason.cancelled': 'Hóa đơn đã bị hủy trong sổ.',
    'einv.reason.no-date': 'Hóa đơn không có ngày.',
    'einv.reason.before-einvoice-from': 'Hóa đơn lập trước ngày bắt đầu dùng hóa đơn điện tử. Hãy phát hành trên phần mềm của nhà cung cấp.',
    'einv.reason.till-sale': 'Đây là giao dịch bán tại quầy. Pacioli chưa phát hành hóa đơn điện tử từ máy tính tiền.',
    'einv.reason.paid-in-points': 'Hóa đơn này được thanh toán một phần bằng điểm thưởng. Điểm thưởng có làm giảm tổng tiền trên hóa đơn điện tử hay không là câu hỏi dành cho kế toán của bạn, nên Pacioli không phát hành. Hãy phát hành trên phần mềm của nhà cung cấp theo hướng dẫn của kế toán.',
    'einv.reason.has-series': 'Hóa đơn đã có ký hiệu hoặc số hóa đơn điện tử: đã được phát hành ở nơi khác (nhập vào).',
    'einv.reason.not-signed': 'Hóa đơn được duyệt trước khi áp dụng hóa đơn điện tử, nên lần duyệt không bao gồm hóa đơn điện tử. Hãy phát hành trên phần mềm của nhà cung cấp.',
    'einv.reason.no-symbol': 'Chưa phát hành: khi được duyệt, mẫu số và ký hiệu hóa đơn điện tử không tạo thành ký hiệu (Thông tư 91/2026 Điều 4).',
    'einv.noSymbol.rule': 'Thông tư 91/2026 Điều 4: mẫu số một chữ số, rồi ký hiệu kèm năm của từng hóa đơn, ví dụ 1 và CTAA: 1C27TAA năm 2027',
    'einv.reason.original-not-issued-here': 'Đây là hóa đơn điều chỉnh giảm cho một hóa đơn không do Pacioli phát hành. Hãy phát hành hóa đơn điều chỉnh trên phần mềm của nhà cung cấp.',
    'einv.reason.original-pending': 'Đây là hóa đơn điều chỉnh giảm được ghi sổ khi hóa đơn gốc còn đang được phát hành, trước khi Pacioli phát hành hóa đơn điều chỉnh. Hãy phát hành hóa đơn điều chỉnh trên phần mềm của nhà cung cấp.',
    'einv.reason.original-refused': 'Đây là hóa đơn điều chỉnh giảm được ghi sổ khi nhà cung cấp đã từ chối hóa đơn gốc, nên không có gì để điều chỉnh. Hãy hủy hóa đơn điều chỉnh, phát hành hóa đơn gốc, rồi lập lại hóa đơn điều chỉnh.',
    'einv.reasonAdjusting.not-signed': 'Đây là hóa đơn điều chỉnh giảm được ghi sổ trước khi Pacioli phát hành hóa đơn điều chỉnh, nên lần duyệt không bao gồm hóa đơn điện tử nào. Hãy phát hành hóa đơn điều chỉnh trên phần mềm của nhà cung cấp.',
    'einv.code.PACIOLI_NO_PROVIDER': 'Chưa gửi gì: nhà cung cấp hóa đơn điện tử của công ty chưa được cài trong Pacioli.',
    'einv.code.PACIOLI_NO_CREDENTIALS': 'Chưa gửi gì: chưa thiết lập tài khoản nhà cung cấp. Hãy lưu tên đăng nhập và mật khẩu của nhà cung cấp vào mục bí mật của RealTimeX cho công ty này, với tên {user} và {password}, rồi thử lại.',
    'einv.code.PACIOLI_NOT_POSTED': 'Chưa gửi gì: hóa đơn không còn được ghi sổ.',
    'einv.code.PACIOLI_SERIES_REFUSED': 'Chưa gửi gì: hóa đơn được duyệt với ký hiệu mà quy tắc kiểm tra hiện nay không chấp nhận. Hãy hủy hóa đơn và lập lại theo ký hiệu trong Cài đặt.',
    'einv.providerSaid': 'Nhà cung cấp trả lời:',
    'einv.refusedTodo': 'Cách xử lý: nếu nhà cung cấp báo lỗi về tài khoản hoặc kết nối, hãy sửa rồi thử lại. Nếu lỗi nằm ở cài đặt hóa đơn điện tử của công ty (ký hiệu hoặc mẫu số), hãy sửa cài đặt, rồi hủy hóa đơn trong sổ và lập lại: thử lại vẫn gửi đúng nội dung đã duyệt. Nếu lỗi nằm ở chính hóa đơn (ví dụ sai mã số thuế người mua), hãy hủy hóa đơn trong sổ (chưa phát hành gì) và lập lại với thông tin đúng.',
    'einv.unknownTodo': 'Khi bạn thử lại, Pacioli hỏi nhà cung cấp trước xem đã có hóa đơn này chưa, và chỉ gửi nếu chưa có: hóa đơn không bao giờ bị phát hành hai lần.',
    'einv.cancelledNoRetry': 'Hóa đơn này đã bị hủy trong sổ, nên không có gì để phát hành và không có gì để thử lại.',
    'einv.adjusts': 'Hóa đơn điều chỉnh cho',
    'einv.waitingFor': 'Đang chờ hóa đơn điện tử của {invoice}: hóa đơn này sẽ được gửi tới nhà cung cấp khi hóa đơn đó đã được phát hành. Nếu hóa đơn đó bị từ chối hoặc chưa rõ kết quả, hãy mở nó (liên kết ở trên) và thử lại trước.',
    'einv.adjustedBy': 'Được điều chỉnh bởi',
    'einv.list.adjusts': 'Điều chỉnh {invoice}',
    'einv.list.waiting': 'Đang chờ {invoice}',
    'einv.series': 'Ký hiệu',
    'einv.number': 'Số hóa đơn',
    'einv.issuedAt': 'Thời điểm phát hành',
    'einv.lookupCode': 'Mã tra cứu',
    'einv.authorityCode': 'Mã của cơ quan thuế',
    'einv.authorityCodeWaiting': 'Chưa có',
    'einv.provider': 'Nhà cung cấp',
    'einv.attempts': 'Số lần gửi',
    'einv.invoiceFacts': 'Hóa đơn',
    'einv.events': 'Diễn biến',
    'einv.event.queued': 'Đưa vào hàng chờ',
    'einv.event.sending': 'Gửi tới nhà cung cấp',
    'einv.event.looking-up': 'Hỏi nhà cung cấp đã có hóa đơn chưa',
    'einv.event.issued': 'Đã phát hành',
    'einv.event.awaiting-code': 'Đã phát hành; chờ mã của cơ quan thuế',
    'einv.event.authority-code': 'Đã nhận mã của cơ quan thuế',
    'einv.event.refused': 'Nhà cung cấp từ chối',
    'einv.event.unknown': 'Không có phản hồi: chưa rõ kết quả',
    'einv.event.not-found': 'Nhà cung cấp chưa có hóa đơn này',
    'einv.event.not-sent': 'Chưa gửi',
    'einv.event.interrupted': 'Bị gián đoạn (máy chủ dừng khi đang gửi)',
    'einv.event.retry': 'Chủ sở hữu thử lại',
    'einv.retry.title': 'Thử lại',
    'einv.retry.what': 'Đưa hóa đơn vào hàng chờ lần nữa. Pacioli hỏi nhà cung cấp trước xem đã có hóa đơn này chưa, và chỉ gửi nếu chưa có. Tên và lý do của bạn được ghi lại.',
    'einv.retry.reasonRequired': 'Hãy ghi lý do thử lại.',
    'einv.retry.send': 'Thử phát hành lại',
    'einv.card.title': 'Hóa đơn điện tử',
    'einv.card.open': 'Xem hóa đơn điện tử',
    'vatReturn.title': 'Tờ khai thuế GTGT 01/GTGT',
    'vatReturn.preview': 'Bản xem trước: kế toán Việt Nam phải rà soát trước khi sử dụng. Pacioli không bao giờ nộp hay gửi tờ khai thuế.',
    'vatReturn.declares': 'Kê khai theo',
    'vatReturn.monthly': 'Tháng',
    'vatReturn.quarterly': 'Quý',
    'vatReturn.year': 'Năm',
    'vatReturn.month': 'Tháng',
    'vatReturn.quarter': 'Quý',
    'vatReturn.quarterN': 'Quý {n}',
    'vatReturn.print': 'In (hoặc lưu PDF)',
    'vatReturn.refused.beforeForm': 'Kỳ này trước tháng 07/2026. Tờ khai của kỳ này theo mẫu trước Thông tư 89/2026, Pacioli chưa đối chiếu với văn bản nên không lập. Hãy chọn kỳ từ tháng 07/2026.',
    'vatReturn.refused.notByDeduction': 'Nhóm thuế {group} nộp thuế GTGT theo tỷ lệ % trên doanh thu nên công ty này không kê khai theo mẫu 01/GTGT của phương pháp khấu trừ. Công ty kê khai theo mẫu 04/GTGT (tên mẫu là bản xem trước, cần kế toán xác nhận). Pacioli chưa lập mẫu này.',
    'vatReturn.refused.household': 'Hộ kinh doanh không áp dụng phương pháp khấu trừ nên không kê khai theo mẫu 01/GTGT mà kê khai thuế GTGT theo mẫu 01/CNKD (tên mẫu là bản xem trước, cần kế toán xác nhận).',
    'vatReturn.refused.landlord': 'Cá nhân cho thuê bất động sản không áp dụng phương pháp khấu trừ nên không kê khai theo mẫu 01/GTGT. Thuế GTGT từ tiền thuê kê khai trên mẫu 01/BĐS, ở trang Tiền thuê và thuế.',
    'vatReturn.refused.direct':
      'Công ty tính thuế GTGT theo phương pháp trực tiếp nên không kê khai theo mẫu 01/GTGT của phương pháp khấu trừ. Công ty kê khai theo mẫu 04/GTGT (tên mẫu là bản xem trước, cần kế toán xác nhận). Pacioli chưa lập mẫu này.',
    'vatReturn.vatInCost': '{amount} thuế GTGT thuộc các hóa đơn mua vào lập trong thời gian công ty không được khấu trừ. Khoản này đã tính vào chi phí hoặc giá gốc nên không có trong [24] và [25]. Giá trị chưa có thuế của các hóa đơn này có trong [23].',
    'vatReturn.percentDays': 'Từ {from} đến {to}, công ty thuộc nhóm thuế {group}, nộp thuế GTGT theo tỷ lệ % trên doanh thu. Số liệu của tờ khai này gồm cả những ngày đó.',
    'vatReturn.directDays':
      'Từ {from} đến {to}, công ty tính thuế GTGT theo phương pháp trực tiếp. Số liệu của tờ khai này gồm cả những ngày đó.',
    'vatReturn.percentDaysAsk': 'Hãy hỏi kế toán cách kê khai những ngày đó trước khi dùng tờ khai này.',
    'vatReturn.refused.notVietnam': 'Tờ khai thuế GTGT 01/GTGT dành cho công ty Việt Nam có tài khoản 1331 và 33311 trong hệ thống tài khoản (Thông tư 133 hoặc Thông tư 99).',
    'vatReturn.notTheirs.microNoGroup': 'Không có nhóm thuế nào áp dụng cho kỳ này: nhóm 1 và nhóm 2 nộp thuế GTGT theo tỷ lệ % trên doanh thu (04/GTGT), nhóm 3 và nhóm 4 theo phương pháp khấu trừ (01/GTGT, đọc ở đây). Tên các mẫu là bản xem trước, cần kế toán xác nhận.',
    'vatReturn.notTheirs.microRecorded': 'Không có nhóm thuế nào áp dụng cho kỳ này: nhóm thuế {group} đã được ghi nhận và áp dụng từ ngày {date}. Nhóm 1 và nhóm 2 nộp thuế GTGT theo tỷ lệ % trên doanh thu (04/GTGT), nhóm 3 và nhóm 4 theo phương pháp khấu trừ (01/GTGT, đọc ở đây). Tên các mẫu là bản xem trước, cần kế toán xác nhận.',
    'vatReturn.notTheirs.microPercent': 'Nhóm thuế {group} nộp thuế GTGT theo tỷ lệ % trên doanh thu, nên công ty này kê khai theo mẫu 04/GTGT, không phải 01/GTGT (tên mẫu là bản xem trước, cần kế toán xác nhận). Trang này đọc tờ khai 01/GTGT của phương pháp khấu trừ.',
    'vatReturn.notTheirs.household': 'Hộ kinh doanh không kê khai theo mẫu 01/GTGT mà kê khai thuế GTGT theo mẫu 01/CNKD (tên mẫu là bản xem trước, cần kế toán xác nhận). Trang này đọc tờ khai 01/GTGT của phương pháp khấu trừ.',
    'vatReturn.ticked': 'Có (đánh dấu)',
    'vatReturn.notTicked': 'Không',
    'vatReturn.vndFrom': "Bằng VND, theo từng chứng từ: {asEntered} chứng từ ghi bằng VND, {converted} chứng từ quy đổi theo tỷ giá của chính chứng từ đó.",
    'vatReturn.rateChanged': "{document}: tỷ giá VND trước là {old} ({oldSource}); nay là {rate} ({source}).",
    'vatReturn.ledgerCurrency': "Đối chiếu sổ bằng {currency}: so sánh hóa đơn đã ghi sổ với sổ cái. Tờ khai phía trên bằng VND.",
    'vatReturn.col.postedInvoices': "Hóa đơn đã ghi sổ",
    "vatReturn.notFilled.23": "Chưa bao gồm thuế GTGT nhà thầu khi chưa có thông tin nhà thầu. Nhờ trợ lý hoặc kế toán lập từ từng chứng từ thanh toán bằng VND.",
    'vatReturn.notFilled.22': "bằng 0 trong bản xem trước. Hãy nhờ kế toán cung cấp số thuế còn được khấu trừ từ tờ khai đã nộp kỳ trước, rồi nhờ agent đưa số này vào bản xem trước.",
    'vatReturn.refused.missingRates': "{count} chứng từ sau cần tỷ giá VND: {documents}. Ghi tỷ giá và nguồn của từng chứng từ bằng set_vnd_rates, rồi mở lại tờ khai.",
    'vatReturn.missingRates.fact.other': "{count} chứng từ chưa có tỷ giá VND. Chưa thể hiển thị tờ khai.",
    'vatReturn.missingRates.owner': "Hãy ghi tỷ giá VND của từng chứng từ, rồi mở lại tờ khai. Agent của bạn cũng có thể ghi.",
    'vatReturn.missingRates.more.other': "và {count} chứng từ khác",
    'vatReturn.period': '{declares}, {from} – {to}, đơn vị {currency}',
    'vatReturn.col.indicator': 'Chỉ tiêu',
    'vatReturn.col.label': 'Nội dung',
    'vatReturn.col.value': 'Số tiền',
    'vatReturn.source.ledgerOf':
      'Theo sổ cái ({accounts} trừ {output} ngày trước kỳ)',
    'vatReturn.source.ledger': 'Theo sổ cái (1331 trừ 33311 ngày trước kỳ)',
    'vatReturn.source.ledger.owner': 'Theo sổ của bạn, ngày trước kỳ',
    'vatReturn.source.stated': 'Theo số đã nhập',
    'vatReturn.source.statedOver': 'Theo số đã nhập (sổ cái: {amount})',
    'vatReturn.secondary': 'Nguồn thứ cấp',
    'vatReturn.secondaryTitle': 'Chỉ tiêu theo nguồn thứ cấp',
    'vatReturn.secondaryWhy': '{lines} gồm doanh thu thuế suất 8% (giá trị {net}, thuế {vat}) với số thuế đã giảm: mẫu không có dòng 8%. Cách ghi này theo nguồn thứ cấp (hướng dẫn nghiệp vụ), chưa đối chiếu với văn bản gốc: cần kiểm tra.',
    'vatReturn.notFilledTitle': 'Sổ sách không cho biết (chưa điền)',
    'vatReturn.notFilled.23a.owner': 'Hàng hóa nhập khẩu: sổ sách không đánh dấu hóa đơn mua nhập khẩu. Thuế GTGT nộp ở khâu nhập khẩu không nằm trên hóa đơn mua nào, nên phần đối chiếu với sổ sách hiện một khoản chênh lệch.',
    'vatReturn.notFilled.23a': 'Hàng hóa nhập khẩu: sổ sách không đánh dấu hóa đơn mua nhập khẩu, và thuế GTGT nộp ở khâu nhập khẩu (33312) không nằm trên hóa đơn mua nào, nên hiện là chênh lệch sổ cái trên 1331.',
    'vatReturn.notFilled.32b': 'Doanh thu không tính vào giá tính thuế GTGT (ghi chú 3): sổ sách không tách riêng, nên ghi 0 trong [27].',
    'vatReturn.notFilled.34a': 'Doanh thu không thuộc phạm vi luật thuế GTGT (ghi chú 4): sổ sách không tách riêng, nên ghi 0 trong [34].',
    'vatReturn.ledgerTitle': 'Đối chiếu sổ cái',
    'vatReturn.ledgerTitle.owner': 'Có khớp với sổ của bạn không?',
    'vatReturn.ties': 'Khớp sổ cái',
    'vatReturn.ties.owner': 'Khớp với sổ của bạn',
    'vatReturn.differs': 'Chênh lệch với sổ cái',
    'vatReturn.differs.owner': 'Chênh lệch với sổ của bạn',
    'vatReturn.col.account': 'Tài khoản · chỉ tiêu',
    'vatReturn.col.ledger': 'Sổ cái',
    'vatReturn.col.declared': 'Tờ khai',
    'vatReturn.col.difference': 'Chênh lệch',
    'vatReturn.differencesTitle': 'Bút toán gây chênh lệch (không phải hóa đơn trong bảng kê)',
    'vatReturn.difference': '33311 {output}, 1331 {input}',
    'vatReturn.settlementsTitle': 'Bút toán nộp, khấu trừ thuế, không tính',
    'vatReturn.settlement.offset': 'bù trừ 1331 với 33311',
    'vatReturn.settlement.payment': 'nộp thuế',
    'vatReturn.issuesTitle': 'Cần xem lại',
    'vatReturn.issue.noCategory': 'Hóa đơn bán chưa có loại thuế GTGT, {net}: không tính vào chỉ tiêu nào. Hãy gán loại thuế cho từng hóa đơn (VAT-…-OUT), hoặc hỏi kế toán hóa đơn thuộc chỉ tiêu nào.',
    'vatReturn.formula.positive': 'ghi số dương',
    'vatReturn.notOver': 'Kỳ này kết thúc ngày {date}; số liệu còn có thể thay đổi.',
    'vatReturn.issue.BILLS_ON_SALES_VAT':
      'Các hóa đơn mua này ghi thuế GTGT đầu vào sang {account}, nên chỉ tiêu [24] và [25] thiếu {vat}, còn chỉ tiêu [23] thừa {vat}. Nếu chưa nộp tờ khai này, hãy hủy từng hóa đơn và ghi lại với mẫu thuế mua vào. Hóa đơn nào đã thanh toán thì hủy các khoản thanh toán trước và ghi lại sau. Nếu đã nộp tờ khai hoặc đã khóa kỳ, hãy hỏi kế toán trước khi thay đổi.',
    'vatReturn.issue.BILLS_ON_SALES_VAT.notes':
      'Các chứng từ trả lại hàng mua này ghi thuế GTGT đầu vào sang {account}, nên chỉ tiêu [24] và [25] thừa {vat}, còn chỉ tiêu [23] thiếu {vat}. Chúng trả lại hàng của hóa đơn kỳ khác có cùng mẫu thuế, nên hãy hỏi kế toán trước khi thay đổi.',
    'vatReturn.issue.BILLS_VAT_HELD':
      'Các hóa đơn mua này treo thuế GTGT đầu vào trên {account} cho đến khi thanh toán: {vat}. Tờ khai này tính số thuế đó vào chỉ tiêu [24] và [25] của kỳ có hóa đơn, vì hàng mua trả chậm được khấu trừ trước khi thanh toán. Nếu đã quá hạn thanh toán, hoặc thuế được treo vì lý do khác, hãy hỏi kế toán trước khi nộp.',
    'vatReturn.issue.BILLS_VAT_MOVED_WRONG':
      'Các hóa đơn mua này đã thanh toán, nhưng các lần thanh toán đã chuyển từ {account} một số khác với thuế GTGT của hóa đơn: số đúng là {vat}. Tờ khai này tính số thuế đó vào chỉ tiêu [24] và [25] của kỳ có hóa đơn, nên các chỉ tiêu là đúng. Sổ sách thì chưa đúng: trang Khóa sổ cuối kỳ nêu từng hóa đơn và cách sửa.',
    'vatReturn.issue.BILLS_OWE_VAT':
      'Các hóa đơn mua vào này có thuế GTGT mà bạn phải tự nộp cho cơ quan thuế, chẳng hạn cho dịch vụ từ nước ngoài. Tờ khai này đã khấu trừ {vat} trong số thuế đó ở chỉ tiêu [24] và [25], nhưng số thuế đó không có trong [28], nên sổ sách lệch với tờ khai. Chỉ được khấu trừ nếu bạn đã khai và nộp số thuế đó. Hãy hỏi kế toán trước khi nộp tờ khai.',
    'vatReturn.issue.BILLS_OWE_VAT.notes':
      'Các chứng từ trả lại hàng mua này ghi giảm thuế GTGT mà bạn phải tự nộp cho cơ quan thuế. Tờ khai này đã trừ {vat} trong số thuế đó khỏi [24] và [25] nhưng không trừ khỏi [28], nên sổ sách lệch với tờ khai. Chúng trả lại hàng của hóa đơn kỳ khác, nên hãy hỏi kế toán trước khi thay đổi.',
    'vatReturn.issue.SALES_ON_PURCHASE_VAT':
      'Các hóa đơn bán này ghi thuế GTGT đầu ra sang {account}, nên tờ khai này chưa tính: {net} chưa thuế và {vat} thuế GTGT. Nếu chưa nộp tờ khai và chưa phát hành hóa đơn điện tử cho các hóa đơn này, hãy hủy và ghi lại với mẫu thuế bán ra. Hóa đơn nào đã thu tiền thì hủy các khoản thu trước và ghi lại sau. Nếu đã nộp tờ khai, đã khóa kỳ hoặc đã phát hành hóa đơn điện tử, hãy hỏi kế toán trước khi nộp hoặc thay đổi.',
    'vatReturn.issue.SALES_ON_PURCHASE_VAT.notes':
      'Các hóa đơn điều chỉnh giảm này ghi thuế GTGT đầu ra sang {account}, nên tờ khai này chưa trừ: {net} chưa thuế và {vat} thuế GTGT. Chúng điều chỉnh hóa đơn bán của kỳ khác có cùng mẫu thuế, nên hãy hỏi kế toán trước khi thay đổi.',
    'vatReturn.issue.SALES_ON_PURCHASE_VAT_COUNTED':
      'Các hóa đơn bán này ghi thuế GTGT đầu ra sang {account}, nên chỉ tiêu [28] thiếu {vat}, còn doanh thu chưa thuế ở [30] hoặc [32] thừa {vat}. Nếu chưa nộp tờ khai này và chưa phát hành hóa đơn điện tử cho các hóa đơn này, hãy hủy và ghi lại với mẫu thuế bán ra. Hóa đơn nào đã thu tiền thì hủy các khoản thu trước và ghi lại sau. Nếu đã nộp tờ khai, đã khóa kỳ hoặc đã phát hành hóa đơn điện tử, hãy hỏi kế toán trước khi nộp hoặc thay đổi.',
    'vatReturn.issue.SALES_ON_PURCHASE_VAT_COUNTED.notes':
      'Các hóa đơn điều chỉnh giảm này ghi thuế GTGT đầu ra sang {account}, nên chỉ tiêu [28] thừa {vat}, còn doanh thu chưa thuế ở [30] hoặc [32] thiếu {vat}. Chúng điều chỉnh hóa đơn bán của kỳ khác có cùng mẫu thuế, nên hãy hỏi kế toán trước khi thay đổi.',
    'vatReturn.issue.saleAtTill':
      'Lượt bán tại quầy thì không hủy được. Nếu chưa hết kỳ khai thuế, hãy nhận trả lại tại quầy rồi nhập lại lượt bán đó. Nếu đã hết kỳ, hãy hỏi kế toán.',
    'vatReturn.issue.SALES_ON_OWN_TEMPLATE':
      'Các hóa đơn bán này dùng mẫu thuế riêng của công ty, và mẫu không cho biết chúng thuộc chỉ tiêu nào, nên tờ khai này chưa tính: {net} chưa thuế và {vat} thuế GTGT. Mẫu chỉ rõ khi có đúng một dòng ghi thuế vào 33311, ngay hoặc khi khách hàng thanh toán hóa đơn, thuế suất 10%, 8% hoặc 5%, trong đó 8% chỉ vào những ngày được áp dụng. Các hóa đơn này đã đúng trên sổ, nên đừng hủy. Hãy hỏi kế toán chúng thuộc chỉ tiêu nào và bổ sung trước khi nộp.',
    'vatReturn.issue.SALES_ON_OWN_TEMPLATE.owner':
      'Các hóa đơn bán này dùng mẫu thuế riêng của công ty, và mẫu không cho biết chúng thuộc chỉ tiêu nào, nên tờ khai này chưa tính: {net} chưa thuế và {vat} thuế GTGT. Mẫu chỉ rõ khi có đúng một thuế suất 10%, 8% hoặc 5% ghi vào thuế GTGT bán ra, trong đó 8% chỉ vào những ngày được áp dụng. Các hóa đơn này đã đúng trên sổ, nên đừng hủy. Hãy hỏi kế toán chúng thuộc chỉ tiêu nào và bổ sung trước khi nộp.',
    'vatReturn.issue.SALES_ON_OWN_TEMPLATE.notes':
      'Các hóa đơn điều chỉnh giảm này dùng mẫu thuế riêng của công ty nên tờ khai này chưa trừ: {net} chưa thuế và {vat} thuế GTGT. Mẫu chỉ rõ khi có đúng một dòng ghi thuế vào 33311, ngay hoặc khi khách hàng thanh toán hóa đơn, thuế suất 10%, 8% hoặc 5%, trong đó 8% chỉ vào những ngày được áp dụng. Các hóa đơn này đã đúng trên sổ, nên đừng hủy. Hãy hỏi kế toán cần trừ vào chỉ tiêu nào trước khi nộp.',
    'vatReturn.issue.SALES_ON_OWN_TEMPLATE.notes.owner':
      'Các hóa đơn điều chỉnh giảm này dùng mẫu thuế riêng của công ty nên tờ khai này chưa trừ: {net} chưa thuế và {vat} thuế GTGT. Mẫu chỉ rõ khi có đúng một thuế suất 10%, 8% hoặc 5% ghi vào thuế GTGT bán ra, trong đó 8% chỉ vào những ngày được áp dụng. Các hóa đơn này đã đúng trên sổ, nên đừng hủy. Hãy hỏi kế toán cần trừ vào chỉ tiêu nào trước khi nộp.',
    'vatReturn.issue.SALES_ON_UNKNOWN_TEMPLATE':
      'Các hóa đơn bán này dùng mẫu thuế mà tờ khai này không nhận ra nên chưa tính: {net} chưa thuế và {vat} thuế GTGT. Hãy hỏi kế toán chúng thuộc chỉ tiêu nào và bổ sung trước khi nộp.',
    'vatReturn.issue.SALES_ON_UNKNOWN_TEMPLATE.notes':
      'Các hóa đơn điều chỉnh giảm này dùng mẫu thuế mà tờ khai này không nhận ra nên chưa trừ: {net} chưa thuế và {vat} thuế GTGT. Hãy hỏi kế toán cần trừ vào chỉ tiêu nào trước khi nộp.',
    'vatReturn.issue.SALES_WITH_CHARGE':
      'Các hóa đơn bán này có khoản thu thêm không phải thuế GTGT, nên tờ khai bỏ qua các dòng đó: {net}, và khoản thu thêm {charge}. Hãy hỏi kế toán các dòng này thuộc chỉ tiêu nào. Khoản thu hộ không nằm trong giá tính thuế, còn phụ thu mà bạn được hưởng thì có, và có thể phải chịu thuế GTGT.',
    'vatReturn.issue.SALES_WITH_CHARGE.notes':
      'Các hóa đơn điều chỉnh giảm này có khoản thu thêm không phải thuế GTGT, nên tờ khai không trừ các dòng đó: {net}, và khoản thu thêm {charge}. Hãy hỏi kế toán cần trừ các dòng đó vào chỉ tiêu nào. Khoản thu hộ không nằm trong giá tính thuế, còn phụ thu mà bạn được hưởng thì có, và có thể phải chịu thuế GTGT.',
    'vatReturn.issue.SALES_BESIDE_HELD_VAT':
      'Các hóa đơn bán này có khoản thuế hoặc khoản thu thêm trên {account}, là tài khoản bạn cũng dùng để treo thuế GTGT, nên Pacioli không biết đó có phải thuế GTGT không. Tờ khai bỏ qua các dòng đó: {net}, và {charge} trên tài khoản này. Trước khi nộp, hãy hỏi kế toán đó có phải thuế GTGT không và các dòng này thuộc chỉ tiêu nào.',
    'vatReturn.issue.SALES_BESIDE_HELD_VAT.notes':
      'Các hóa đơn điều chỉnh giảm này có khoản thuế hoặc khoản thu thêm trên {account}, là tài khoản bạn cũng dùng để treo thuế GTGT, nên Pacioli không biết đó có phải thuế GTGT không. Tờ khai không trừ các dòng đó: {net}, và {charge} trên tài khoản này. Trước khi nộp, hãy hỏi kế toán đó có phải thuế GTGT không và cần trừ các dòng đó vào chỉ tiêu nào.',
    'vatReturn.issue.SALES_BESIDE_CHARGE':
      'Các phiên bản Pacioli trước đã tính sai các hóa đơn bán này trong tờ khai: {netBefore} chưa thuế và {vatBefore} thuế GTGT. Nay là {net} và {vat}. Nếu bạn đã nộp tờ khai kỳ này, hãy so với tờ khai đã nộp và hỏi kế toán có cần khai bổ sung không. Nếu có thuế chuyển kỳ sau ở chỉ tiêu [43], hãy kiểm tra cả các tờ khai sau đó.',
    'vatReturn.issue.SALES_BESIDE_CHARGE.lines':
      'Các phiên bản Pacioli trước đã ghi một phần của các hóa đơn bán này vào sai chỉ tiêu trong tờ khai. Tổng số không đổi: {net} chưa thuế và {vat} thuế GTGT. Nếu bạn đã nộp tờ khai kỳ này, hãy so từng chỉ tiêu với tờ khai đã nộp và hỏi kế toán có cần khai bổ sung không.',
    'vatReturn.issue.EARLIER_PERIOD_CHANGED':
      'Một kỳ trước đã thay đổi. Ở chỉ tiêu [22], hãy dùng chỉ tiêu [43] của tờ khai gần nhất đã nộp, không dùng số trên sổ. Nếu không, cùng một số thuế có thể bị tính hai lần, ở đây và ở [37] hoặc [38].',
    'vatReturn.changes.what':
      'Phiên bản này tính cả những hóa đơn mà các phiên bản trước bỏ sót hoặc đưa vào chỉ tiêu khác, nên số liệu của {period} đã thay đổi. “Trước” là số mà phiên bản {version} sẽ hiển thị, không phải số bạn đã nộp.',
    'vatReturn.changes.filedOrNot':
      'Nếu chưa nộp tờ khai này, hãy dùng số mới. Nếu đã nộp, hãy so với tờ khai đã nộp: nếu khi đó bạn đã tự bổ sung các hóa đơn này thì có thể không còn gì phải sửa.',
    'vatReturn.changes.tooLittle':
      'Nếu khi đó còn thiếu, {period} đã khai thiếu {amount} thuế GTGT phải nộp. Hãy sớm hỏi kế toán về việc khai bổ sung cho kỳ đó. Số thuế tăng thêm phải nộp kèm tiền chậm nộp, và nên khai trước khi cơ quan thuế công bố quyết định kiểm tra.',
    'vatReturn.changes.tooMuch':
      'Nếu khi đó còn thiếu số thuế đầu vào này, {period} đã khai thừa {amount} thuế phải nộp. Đừng khai lại kỳ đó trước khi hỏi kế toán. Thuế GTGT đầu vào bị bỏ sót thường được khai ở chỉ tiêu [38] của tờ khai kỳ phát hiện, trước khi cơ quan thuế công bố quyết định kiểm tra.',
    'vatReturn.changes.tooMuchSales':
      'Nếu khi đó còn thiếu, {period} đã khai thừa {amount} thuế GTGT phải nộp. Hãy hỏi kế toán về việc khai bổ sung cho kỳ đó và về số thuế đã nộp thừa.',
    'vatReturn.changes.selfPaid':
      'Trong đó có {amount} là thuế GTGT mà bạn phải tự nộp cho cơ quan thuế đối với hàng hóa, dịch vụ mua vào, chẳng hạn dịch vụ từ nước ngoài. Số này không có trong [28]. Chỉ được khấu trừ nếu bạn đã khai và nộp số thuế đó. Hãy hỏi kế toán trước khi khấu trừ hoặc sửa tờ khai đã nộp.',
    'vatReturn.changes.more':
      'Kỳ này còn có thay đổi khác, và mỗi phần có thể phải khai ở một tờ khai khác nhau. Nếu đã nộp, hãy sớm hỏi kế toán.',
    'vatReturn.changes.paidMonth':
      'Nếu bạn đã khai thuế GTGT của các hóa đơn bán ra này vào tháng khách hàng trả tiền, thì cũng phải sửa tờ khai của tháng đó. Nếu không, số thuế này sẽ bị nộp hai lần.',
    'vatReturn.changes.carried':
      'Số thuế phải nộp của {period} không đổi, chỉ thay đổi số thuế còn được khấu trừ chuyển kỳ sau: trước là {before}, nay là {now}. Nếu đã nộp tờ khai này, hãy hỏi kế toán. Phần chênh lệch thường được khai ở tờ khai kỳ phát hiện: chỉ tiêu [38] nếu số chuyển kỳ sau tăng, [37] nếu giảm.',
    'vatReturn.changes.both':
      'Kỳ này có thay đổi ở cả thuế GTGT bán ra và thuế GTGT đầu vào, và hai phần có thể phải khai ở các tờ khai khác nhau. Nếu đã nộp, hãy hỏi kế toán cách sửa từng phần.',
    'vatReturn.changes.title':
      'Số liệu của {period} đã thay đổi',
    'vatReturn.changes.link':
      'Số liệu đã thay đổi: xem lý do',
    'vatReturn.changes.some':
      '{shown} trong {count} chỉ tiêu đã thay đổi',
    'vatReturn.changes.showAll':
      'Hiện tất cả {count}',
    'vatReturn.changes.showFewer':
      'Hiện ít hơn',
    'vatReturn.changes.allDocuments':
      'Tất cả hóa đơn: {count}',
    'vatReturn.changes.earlier':
      '[22] cũng đã thay đổi do một kỳ trước: xem ghi chú dưới chỉ tiêu này trong tờ khai. Phần dưới đây chỉ nói về {period}.',
    'vatReturn.changes.quarter':
      'quý {n} năm {year}',
    'vatReturn.changes.before':
      'Trước',
    'vatReturn.changes.now':
      'Nay',
    'vatReturn.changes.why.ownTemplate':
      'Hóa đơn bán ra dùng mẫu thuế riêng của bạn: {net} chưa thuế, {vat} thuế GTGT.',
    'vatReturn.changes.why.inputVat':
      'Thuế GTGT đầu vào trên 1332, hoặc treo đến khi trả tiền hóa đơn: {vat}.',
    'vatReturn.changes.why.inputVat.owner':
      'Thuế GTGT đầu vào của tài sản cố định, hoặc treo đến khi trả tiền hóa đơn: {vat}.',
    'vatReturn.changes.why.reverseCharge':
      'Hóa đơn mua vào có thuế GTGT không trả cho nhà cung cấp: giá trị ở [23] nay là số trả cho nhà cung cấp.',
    'vatReturn.changes.why.mixedSale':
      'Hóa đơn bán ra có dòng dùng thuế đầu vào: các dòng còn lại nay giữ đúng thuế của mình.',
    'vatReturn.changes.why.besideCharge':
      'Hóa đơn bán ra dùng nhiều mẫu thuế: mỗi dòng hàng nay có đúng doanh thu và thuế GTGT của mình.',
    'vatReturn.issue.ledgerDiffers': 'Sổ cái chênh lệch với tờ khai: xem phần đối chiếu sổ cái.',
    'vatReturn.issue.ledgerDiffers.owner': 'Tờ khai không khớp với sổ của bạn: xem phần “Có khớp với sổ của bạn không?”.',
    'vatReturn.notFilled.37': 'Không có trong sổ sách: ghi 0.',
    'vatReturn.notFilled.38': 'Không có trong sổ sách: ghi 0.',
    'vatReturn.notFilled.39a': 'Không có trong sổ sách: ghi 0.',
    'vatReturn.notFilled.40b': 'Không có trong sổ sách: ghi 0.',
    'vatReturn.line.21': 'Không phát sinh hoạt động mua, bán trong kỳ',
    'vatReturn.line.22': 'Thuế GTGT còn được khấu trừ kỳ trước chuyển sang',
    'vatReturn.line.23': 'Giá trị hàng hóa, dịch vụ mua vào',
    'vatReturn.line.24': 'Thuế GTGT của hàng hóa, dịch vụ mua vào',
    'vatReturn.line.25': 'Thuế GTGT của hàng hóa, dịch vụ mua vào được khấu trừ kỳ này',
    'vatReturn.line.26': 'Hàng hóa, dịch vụ bán ra không chịu thuế GTGT',
    'vatReturn.line.27': 'Hàng hóa, dịch vụ bán ra chịu thuế GTGT',
    'vatReturn.line.28': 'Thuế GTGT của hàng hóa, dịch vụ bán ra chịu thuế',
    'vatReturn.line.29': 'Hàng hóa, dịch vụ bán ra chịu thuế suất 0%',
    'vatReturn.line.30': 'Hàng hóa, dịch vụ bán ra chịu thuế suất 5%',
    'vatReturn.line.31': 'Thuế GTGT, thuế suất 5%',
    'vatReturn.line.32': 'Hàng hóa, dịch vụ bán ra chịu thuế suất 10%',
    'vatReturn.line.33': 'Thuế GTGT, thuế suất 10%',
    'vatReturn.line.32a': 'Hàng hóa, dịch vụ bán ra không kê khai tính nộp thuế',
    'vatReturn.line.34': 'Tổng doanh thu hàng hóa, dịch vụ bán ra',
    'vatReturn.line.35': 'Tổng thuế GTGT của hàng hóa, dịch vụ bán ra',
    'vatReturn.line.36': 'Thuế GTGT phát sinh trong kỳ',
    'vatReturn.line.37': 'Điều chỉnh giảm',
    'vatReturn.line.38': 'Điều chỉnh tăng',
    'vatReturn.line.39a': 'Thuế GTGT nhận bàn giao được khấu trừ trong kỳ',
    'vatReturn.line.40a': 'Thuế GTGT phải nộp của hoạt động sản xuất kinh doanh trong kỳ',
    'vatReturn.line.40b': 'Thuế GTGT mua vào của dự án đầu tư được bù trừ với thuế GTGT còn phải nộp',
    'vatReturn.line.40': 'Thuế GTGT còn phải nộp trong kỳ',
    'vatReturn.line.41': 'Thuế GTGT chưa khấu trừ hết kỳ này',
    'vatReturn.line.42': 'Thuế GTGT đề nghị hoàn',
    'vatReturn.line.43': 'Thuế GTGT còn được khấu trừ chuyển kỳ sau',
    // issue 120 SG7: Singapore's GST F5 return page (a preview).
    // issue 120 (task inf0, lic): confirming older invoices’ UEN.
    // Issue 120 (task gn1): the owner corrects a customer's GST registration number.
    'partyGst.title': 'Sửa số đăng ký GST của khách hàng',
    'partyGst.lead': 'Chỉ dùng khi số đang lưu bị sai. Hãy kiểm tra số đúng trên giấy đăng ký GST của khách hàng. Chỉ bạn mới làm được việc này.',
    'partyGst.now': 'Đang lưu: {number}',
    'partyGst.nowNone': 'Chưa lưu số đăng ký GST nào.',
    'partyGst.noneNote': 'Không có gì để sửa. Việc thêm số do trợ lý làm, và luôn được phép.',
    'partyGst.moved': 'Số đang lưu đã thay đổi khi trang này đang mở. Số hiện tại được hiển thị ở trên; hãy kiểm tra rồi xác nhận lại.',
    'partyGst.movedNone': 'Số đang lưu đã bị xóa khi trang này đang mở, nên giờ không còn gì để sửa.',
    'partyGst.choice': 'Bạn muốn làm gì',
    'partyGst.correct': 'Sửa số',
    'partyGst.remove': 'Xóa số: khách hàng chưa bao giờ đăng ký GST',
    'partyGst.number': 'Số đăng ký GST đúng',
    'partyGst.effects': 'Việc này thay đổi những gì',
    'partyGst.changes': 'Thay đổi',
    'partyGst.change.new': 'Hóa đơn mới, giấy báo có và bản nháp dùng số mới.',
    'partyGst.change.newRemove': 'Hóa đơn mới, giấy báo có và bản nháp không ghi số đăng ký GST.',
    'partyGst.change.drafts': 'Bản nháp đã duyệt cần duyệt lại: {count}',
    'partyGst.change.reprint': 'Hóa đơn bán đã ghi sổ không lưu kèm số, sẽ in lại với số mới: {count}',
    'partyGst.change.reprintRemove': 'Hóa đơn bán đã ghi sổ không lưu kèm số, sẽ in lại không có số: {count}',
    'partyGst.change.purchasesRemove': 'Hóa đơn mua đã ghi sổ từ bên này, bản in sẽ không có số; kiểm tra InvoiceNow sẽ đánh dấu các hóa đơn trong phạm vi vì thiếu số GST của nhà cung cấp: {count}',
    'partyGst.change.purchases': 'Hóa đơn mua đã ghi sổ từ bên này, bản in và bảng kê mua vào GST sẽ hiện số mới: {count}',
    'partyGst.f5.title': 'Hóa đơn theo cơ chế khách hàng tự kê khai mà tờ khai GST F5 sẽ đánh dấu: {count}',
    'partyGst.f5.body': 'Cơ chế khách hàng tự kê khai (SRCA-S) chỉ áp dụng cho khách hàng đã đăng ký GST. Những hóa đơn chưa có giấy báo có cần một giấy báo có và một hóa đơn mới theo thuế suất tiêu chuẩn, do trợ lý lập. Bạn vẫn có thể xác nhận.',
    'partyGst.keeps': 'Không thay đổi',
    'partyGst.keepsLine': 'Hóa đơn bán đã ghi sổ với số {number}, vẫn giữ số đó: {count}',
    'partyGst.keepsNone': 'Không có hóa đơn bán đã ghi sổ nào mang số {number}.',
    'partyGst.mark.prepared': 'Đã lập tệp InvoiceNow',
    'partyGst.notListed': 'Chỉ liệt kê {count} hóa đơn mới nhất.',
    'partyGst.fixOne': 'Để sửa một hóa đơn, hãy nhờ trợ lý lập giấy báo có cho hóa đơn đó và một hóa đơn mới.',
    'partyGst.summary.correct': 'Lưu {to} thay cho {from} cho các chứng từ mới. Hóa đơn bán đã ghi sổ giữ số đã xuất.',
    'partyGst.summary.remove': 'Xóa {from}: chứng từ mới không ghi số. Hóa đơn bán đã ghi sổ giữ số đã xuất.',
    'partyGst.confirm': 'Xác nhận',
    'partyGst.confirmCorrect': 'Sửa số này',
    'partyGst.confirmRemove': 'Xóa số này',
    'partyGst.done.headingCorrect': 'Đã sửa số',
    'partyGst.done.headingRemove': 'Đã xóa số',
    'partyGst.done.now': 'Số đăng ký GST đang lưu hiện là {number}.',
    'partyGst.done.nowNone': '{party} hiện không có số đăng ký GST nào được lưu.',
    'partyGst.done.shape': 'Đã lưu, nhưng số này không giống số đăng ký GST. Hãy đối chiếu với giấy đăng ký GST của khách hàng.',
    'partyGst.done.kept': 'Hóa đơn bán đã ghi sổ với số {number}: {count}. Các hóa đơn này vẫn giữ số đó.',
    'partyGst.done.next': 'Tiếp theo: với mỗi hóa đơn cần số đúng, hãy nhờ trợ lý lập giấy báo có cho hóa đơn đó và một hóa đơn mới.',
    'partyGst.done.back': 'Quay lại {page}',
    'partyGst.error.choice': 'Hãy chọn sửa số hoặc xóa số.',
    'partyGst.error.empty': 'Hãy nhập số đúng.',
    'partyGst.error.same': 'Đây đã là số đang lưu.',
    'partyGst.error.number': 'Không lưu được số này. Hãy kiểm tra và nhập lại.',
    'invoiceNowConfirm.title': 'Xác nhận UEN trên hóa đơn cũ',
    'invoiceNowConfirm.sides.sales': 'Khách hàng',
    'invoiceNowConfirm.sides.purchase': 'Nhà cung cấp',
    'invoiceNowConfirm.sides.both': 'Khách hàng và nhà cung cấp',
    'invoiceNowConfirm.lead':
      'Các hóa đơn này được ghi sổ trước khi Pacioli lưu UEN kèm từng hóa đơn. Hãy kiểm tra UEN trên hóa đơn gốc và xác nhận tại đây. Chỉ bạn mới làm được, và không sửa lại được.',
    'invoiceNowConfirm.documents': 'Chứng từ ({count})',
    'invoiceNowConfirm.sales': 'Bán hàng ({count})',
    'invoiceNowConfirm.purchases': 'Mua hàng ({count})',
    'invoiceNowConfirm.more':
      'Còn {count} chứng từ nữa sau các chứng từ này: hãy xác nhận tiếp.',
    'invoiceNowConfirm.choice': 'Các hóa đơn này là của ai?',
    'invoiceNowConfirm.business': 'Doanh nghiệp',
    'invoiceNowConfirm.number': 'UEN hoặc số đăng ký, như trên hóa đơn',
    'invoiceNowConfirm.numberHint':
      'Doanh nghiệp nước ngoài có thể dùng số đăng ký của họ.',
    'invoiceNowConfirm.gstNumber':
      'Số đăng ký GST của khách hàng, như trên hóa đơn',
    'invoiceNowConfirm.gstNumberHint':
      'Chỉ điền nếu hóa đơn bán hàng có ghi số này; nếu không, để trống. Số này chỉ được lưu trên các hóa đơn bán hàng.',
    'invoiceNowConfirm.individual': 'Cá nhân',
    'invoiceNowConfirm.individualSales':
      'Khách hàng là cá nhân: InvoiceNow ghi NA.',
    'invoiceNowConfirm.individualPurchases':
      'Chủ doanh nghiệp tư nhân không có UEN: InvoiceNow dùng số đăng ký GST của họ, được kiểm tra riêng.',
    'invoiceNowConfirm.partyNow': 'Hiện ghi trên đối tác: {value}',
    'invoiceNowConfirm.partyNowIndividual': 'cá nhân',
    'invoiceNowConfirm.partyNowUen':
      'Hiện ghi trên đối tác: UEN hoặc số đăng ký {value}',
    'invoiceNowConfirm.partyNowGst':
      'Hiện ghi trên đối tác: số đăng ký GST {value}',
    'invoiceNowConfirm.summary.business':
      'Xác nhận UEN hoặc số đăng ký {number} cho {count} chứng từ. Sau khi xác nhận, bạn không thể sửa lại.',
    'invoiceNowConfirm.summary.businessOne':
      'Xác nhận UEN hoặc số đăng ký {number} cho 1 chứng từ. Sau khi xác nhận, bạn không thể sửa lại.',
    'invoiceNowConfirm.summary.businessGst':
      'Xác nhận UEN hoặc số đăng ký {number} và số đăng ký GST của khách hàng {gst} cho {count} chứng từ. Sau khi xác nhận, bạn không thể sửa lại.',
    'invoiceNowConfirm.summary.businessGstOne':
      'Xác nhận UEN hoặc số đăng ký {number} và số đăng ký GST của khách hàng {gst} cho 1 chứng từ. Sau khi xác nhận, bạn không thể sửa lại.',
    'invoiceNowConfirm.summary.businessGstSome':
      'Xác nhận UEN hoặc số đăng ký {number} cho {count} chứng từ, và số đăng ký GST của khách hàng {gst} cho các hóa đơn bán hàng trong số đó ({sales}). Sau khi xác nhận, bạn không thể sửa lại.',
    'invoiceNowConfirm.summary.gstNoSales':
      'Lần này số đăng ký GST không được lưu: không có chứng từ nào được chọn là hóa đơn bán hàng.',
    'invoiceNowConfirm.summary.individual':
      'Xác nhận {count} chứng từ là của cá nhân (không có số). Sau khi xác nhận, bạn không thể sửa lại.',
    'invoiceNowConfirm.summary.individualOne':
      'Xác nhận 1 chứng từ là của cá nhân (không có số). Sau khi xác nhận, bạn không thể sửa lại.',
    'invoiceNowConfirm.confirm': 'Xác nhận',
    'invoiceNowConfirm.error.choice': 'Hãy chọn doanh nghiệp hoặc cá nhân.',
    'invoiceNowConfirm.error.number':
      'Hãy nhập UEN hoặc số đăng ký trên hóa đơn gốc.',
    'invoiceNowConfirm.error.gst':
      'Không thể lưu số đăng ký GST này trên các chứng từ này. Hãy kiểm tra trên hóa đơn bán hàng gốc, hoặc để trống.',
    'invoiceNowConfirm.error.documents': 'Hãy chọn ít nhất một chứng từ.',
    'invoiceNowConfirm.dropped':
      '{numbers} không cần xác nhận nữa (đã được xác nhận, hoặc tệp đã được lập), nên đã bỏ khỏi danh sách. Chưa có gì được lưu. Hãy xác nhận lại cho các chứng từ còn lại.',
    'invoiceNowConfirm.error.notSaved':
      'Chưa có gì được lưu: một trong các chứng từ này hiện không thể xác nhận tại đây. Hãy kiểm tra danh sách rồi xác nhận lại.',
    'invoiceNowConfirm.done.heading': 'Đã xác nhận',
    'invoiceNowConfirm.done.business':
      'UEN hoặc số đăng ký {number} đã được lưu trên {count} chứng từ.',
    'invoiceNowConfirm.done.businessOne':
      'UEN hoặc số đăng ký {number} đã được lưu trên 1 chứng từ.',
    'invoiceNowConfirm.done.businessGst':
      'UEN hoặc số đăng ký {number} và số đăng ký GST của khách hàng {gst} đã được lưu trên {count} chứng từ.',
    'invoiceNowConfirm.done.businessGstOne':
      'UEN hoặc số đăng ký {number} và số đăng ký GST của khách hàng {gst} đã được lưu trên 1 chứng từ.',
    'invoiceNowConfirm.done.businessGstSome':
      'UEN hoặc số đăng ký {number} đã được lưu trên {count} chứng từ, và số đăng ký GST của khách hàng {gst} trên các hóa đơn bán hàng trong số đó ({sales}).',
    'invoiceNowConfirm.done.individual':
      '{count} chứng từ đã được lưu là của cá nhân.',
    'invoiceNowConfirm.done.individualOne':
      '1 chứng từ đã được lưu là của cá nhân.',
    'invoiceNowConfirm.done.remaining':
      'Còn {count} chứng từ của đối tác này cần xác nhận.',
    'invoiceNowConfirm.backToF5': 'Quay lại tờ khai GST F5',
    'invoiceNowConfirm.empty': 'Không còn gì cần xác nhận cho {party}.',
    'gstF5.title': 'Tờ khai GST F5 (bản xem trước)',
    'gstF5.tabTitle': 'Tờ khai GST F5 {from} – {to}',
    'gstF5.preview': 'Bản xem trước: kế toán Singapore phải rà soát trước khi sử dụng. Pacioli không bao giờ nộp hay gửi tờ khai thuế.',
    'gstF5.year': 'Năm tài chính',
    'gstF5.period': 'Kỳ',
    'gstF5.quarters': 'Quý',
    'gstF5.months': 'Tháng',
    'gstF5.otherDates': 'Khoảng ngày khác',
    'gstF5.print': 'In (hoặc lưu PDF)',
    'gstF5.refused.before2024': 'Kỳ này bắt đầu trước ngày 01/01/2024. Pacioli chỉ đọc quy định của IRAS từ năm 2024, nên không lập tờ khai F5 cho kỳ này. Hãy chọn kỳ từ tháng 01/2024, hoặc hỏi kế toán về các kỳ trước đó.',
    'gstF5.refused.notSingapore': 'Tờ khai GST F5 dành cho công ty Singapore, mà công ty này không được thiết lập là công ty Singapore.',
    'gstF5.state.notRegistered': 'Công ty này chưa có số đăng ký GST trong Cài đặt, nên không có tờ khai GST F5 để nộp.',
    'gstF5.state.addNumber': 'Thêm số đăng ký GST',
    'gstF5.state.ownerAdds': 'Chủ sở hữu thêm số này trong Cài đặt.',
    'gstF5.state.notEnded': 'Kỳ này kết thúc ngày {date}, nên số liệu còn có thể thay đổi.',
    'gstF5.state.uncoded.other': '{count} dòng chưa có mã GST, nên các ô có thể chưa đầy đủ.',
    'gstF5.state.seeLines': 'Xem các dòng này',
    'gstF5.state.issues.other': '{count} mục cần xem trước khi nộp tờ khai',
    'gstF5.state.seeIssues.other': 'Xem',
    'gstF5.invoiceNow.title': 'InvoiceNow',
    'gstF5.invoiceNow.body':
      'Công ty đăng ký GST tự nguyện từ ngày 1/4/2026 (công ty mới thành lập: từ ngày 1/11/2025) phải gửi dữ liệu hóa đơn cho IRAS qua InvoiceNow. Pacioli không gửi dữ liệu hóa đơn, nên công ty đó cần dùng một InvoiceNow-Ready Solution bên cạnh Pacioli. Các doanh nghiệp đã đăng ký GST khác sẽ áp dụng từ ngày 1/4/2028 trở đi, tùy theo quy mô.',
    'gstF5.box17.yesValue': 'Có · {value}',
    'gstF5.box17.yes': 'Có',
    'gstF5.box17.no': 'Không',
    'gstF5.issue.caNotRegistered':
      'Mã SRCA-S (bên mua kê khai), nhưng khách hàng {party} chưa có mã số đăng ký GST.',
    'gstF5.issue.caNotRegisteredWhy':
      'IRAS chỉ áp dụng cơ chế bên mua kê khai khi khách hàng đã đăng ký GST; bán cho người khác thì chịu thuế suất tiêu chuẩn (SR). Hãy kiểm tra mã số của khách hàng, hoặc hỏi kế toán về mã thuế.',
    'gstF5.issue.caThreshold':
      'Các dòng theo cơ chế bên mua kê khai có tổng {value} trước GST: không quá 10.000 SGD.',
    'gstF5.issue.caThresholdWhyOption':
      'IRAS áp dụng cơ chế bên mua kê khai khi giá trị trên 10.000 SGD, trừ khi bên bán chọn áp dụng cho khách hàng đó bất kể giá trị theo phương án IRAS cho phép, có thỏa thuận bằng văn bản được hai bên cùng thông báo cho Comptroller of GST của IRAS và đáp ứng các điều kiện hằng năm. Hãy kiểm tra mã thuế với kế toán.',
    'gstF5.notFromBooksNote':
      'Pacioli điền ô 1 đến 9, ô 13 và ô 17 từ sổ sách. Ô 10 đến 12, 14 đến 16 và 18 đến 21 không có trong sổ sách nên được làm mờ: bạn tự trả lời, hoặc hỏi kế toán.',
    'gstF5.notFromBooksNote14':
      'Pacioli điền ô 1 đến 9, ô 13, ô 14 và ô 17 từ sổ sách. Ô 10 đến 12, 15, 16 và 18 đến 21 không có trong sổ sách nên được làm mờ: bạn tự trả lời, hoặc hỏi kế toán.',
    'gstF5.col.box': 'Ô',
    'gstF5.col.toEnter': 'Số cần nhập',
    'gstF5.notFromBooks': 'Không lấy từ sổ sách',
    'gstF5.fromBooks': 'trên sổ sách: {amount}',
    'gstF5.box8.payable': 'phải nộp cho IRAS',
    'gstF5.box8.claimable': 'được IRAS hoàn',
    'gstF5.box8.nil': 'bằng 0: không phải nộp, không được hoàn',
    'gstF5.box.1': 'Tổng giá trị hàng hóa, dịch vụ cung cấp chịu thuế suất tiêu chuẩn',
    'gstF5.box.2': 'Tổng giá trị hàng hóa, dịch vụ cung cấp chịu thuế suất 0%',
    'gstF5.box.3': 'Tổng giá trị hàng hóa, dịch vụ cung cấp được miễn thuế',
    'gstF5.box.4': 'Tổng giá trị ô (1) + (2) + (3)',
    'gstF5.box.5': 'Tổng giá trị hàng hóa, dịch vụ mua vào chịu thuế',
    'gstF5.box.6': 'Thuế GST đầu ra phải nộp',
    'gstF5.box.7': 'Thuế GST đầu vào và số tiền đề nghị hoàn',
    'gstF5.box.8': 'Số GST thuần phải nộp cho IRAS hoặc được IRAS hoàn',
    'gstF5.box.9': 'Tổng giá trị hàng nhập khẩu theo chương trình MES, A3PL hoặc chương trình được phê duyệt khác',
    'gstF5.box.10': 'Doanh nghiệp có đề nghị khấu trừ GST đã hoàn cho khách du lịch không?',
    'gstF5.box.11': 'Doanh nghiệp có đề nghị giảm thuế cho nợ khó đòi và/hoặc hoàn thuế cho giao dịch theo cơ chế người mua tự tính thuế (reverse charge) không?',
    'gstF5.box.12': 'Doanh nghiệp có đề nghị khấu trừ GST phát sinh trước khi đăng ký không?',
    'gstF5.box.13': 'Doanh thu',
    'gstF5.box.14': 'Doanh nghiệp có nhập khẩu dịch vụ và/hoặc hàng hóa giá trị thấp chịu GST theo cơ chế người mua tự tính thuế (reverse charge) không?',
    'gstF5.box.15': 'Doanh nghiệp có vận hành sàn thương mại điện tử cung cấp dịch vụ từ xa chịu GST thay cho nhà cung cấp bên thứ ba không?',
    'gstF5.box.16': 'Doanh nghiệp có phải là đơn vị chuyển phát lại (redeliverer) hoặc nhà vận hành sàn thương mại điện tử cung cấp hàng hóa giá trị thấp nhập khẩu thay cho nhà cung cấp bên thứ ba không?',
    'gstF5.box.17': 'Doanh nghiệp có cung cấp hàng hóa giá trị thấp nhập khẩu chịu GST không?',
    'gstF5.box.18': 'GST thuần theo ô 8 ở trên',
    'gstF5.box.19': 'GST hàng nhập khẩu được hoãn nộp phải nộp',
    'gstF5.box.20': 'Tổng số thuế phải nộp cho IRAS hoặc được IRAS hoàn',
    'gstF5.box.21': 'Tổng giá trị hàng nhập khẩu theo chương trình này',
    'gstF5.box13Caveat': 'Gồm mọi tài khoản thu nhập trên sổ sách. IRAS chỉ hỏi doanh thu chính, không gồm thu nhập ngoài hoạt động kinh doanh như lãi thanh lý tài sản và tiền tài trợ: kế toán sẽ loại các khoản này ra.',
    'gstF5.tieTitle': 'Đối chiếu ô 6 và 7 với sổ sách',
    'gstF5.tieIntro':
      'Ô 6 và 7 là số phát sinh của các tài khoản GST trong kỳ. Mỗi ô được đối chiếu với GST trên các dòng hóa đơn có tính GST: SR hoặc SRLVG khi bán, TX khi mua.',
    'gstF5.tieIntroTwoSided':
      'Dòng mua {codes} có ở cả hai: GST phải nộp ở ô 6, cùng số GST được khấu trừ ở ô 7.',
    'gstF5.ties': 'Khớp sổ sách',
    'gstF5.differs': 'Chênh lệch với sổ sách',
    'gstF5.tie.account': 'Tài khoản',
    'gstF5.tie.boxCode': 'Ô {box} · {code}',
    'gstF5.tie.books': 'Trên sổ sách',
    'gstF5.tie.fromLines': 'Trên các dòng hóa đơn',
    'gstF5.tie.difference': 'Chênh lệch',
    'gstF5.differencesTitle': 'Bút toán gây chênh lệch',
    'gstF5.difference': '{date}, {account} {amount}',
    'gstF5.settlementsTitle': 'Không tính vào ô 6 và 7: bút toán chỉ nộp, nhận hoàn hoặc bù trừ GST',
    'gstF5.settlement.payment': '{date}, nộp GST cho IRAS, {amount}',
    'gstF5.settlement.refund': '{date}, IRAS hoàn GST, {amount}',
    'gstF5.settlement.offset': '{date}, bù trừ GST-Input với GST-Output, {amount}',
    'gstF5.uncodedTitle': 'Dòng chưa có mã GST ({count})',
    'gstF5.uncoded.line': 'dòng {line}',
    'gstF5.uncoded.draft': 'Nháp',
    'gstF5.uncoded.posted': 'Đã ghi sổ',
    'gstF5.uncoded.otherTemplate': 'Mẫu thuế của dòng này, {tax}, không phải mã của IRAS.',
    'gstF5.uncoded.namedAsCode':
      'Mẫu thuế của dòng này, {tax}, mang tên một mã của IRAS nhưng không được thiết lập như mã đó.',
    'gstF5.uncoded.draftWay': 'Hóa đơn nháp chưa tính vào tờ khai cho đến khi được ghi sổ: hãy gán mã GST cho dòng này trước khi ghi sổ.',
    'gstF5.uncoded.draftFact': 'Hóa đơn nháp chưa tính vào tờ khai cho đến khi được ghi sổ với mã GST.',
    'gstF5.uncoded.leftOutSale': 'Dòng này không được tính vào ô 1 đến 4 (ô 13 vẫn tính là doanh thu).',
    'gstF5.uncoded.leftOutPurchase': 'Dòng này không được tính vào ô 5.',
    'gstF5.uncoded.postedWay': 'Hóa đơn đã ghi sổ thì không sửa được: agent có thể điều chỉnh bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới, để chủ sở hữu duyệt.',
    'gstF5.issuesTitle': 'Cần xem lại',
    'gstF5.issue.discount': 'Chiết khấu trên toàn hóa đơn: {amount}.',
    'gstF5.issue.discountAfterTax': 'Chiết khấu {amount}, áp dụng sau thuế.',
    'gstF5.issue.discountWhy': 'IRAS tính hàng hóa, dịch vụ theo giá sau chiết khấu, nhưng GST ở đây được tính trước chiết khấu, nên các ô gồm cả số tiền chưa chiết khấu. Hãy nhờ kế toán điều chỉnh.',
    'gstF5.issue.boxes': 'Các ô liên quan: {boxes}.',
    'gstF5.issue.noBox': 'Không dòng nào của hóa đơn này nằm trong các ô Pacioli điền, nên không ô nào thay đổi.',
    'gstF5.issue.points.other': '{count} điểm thưởng',
    'gstF5.issue.loyalty': 'Dùng {points}, trị giá {value}.',
    'gstF5.issue.loyaltyNoValue': 'Dùng {points}.',
    'gstF5.issue.loyaltyWhy': 'GST được tính trên toàn bộ giá trị các dòng. Nếu điểm thưởng của chính doanh nghiệp được coi là chiết khấu, IRAS sẽ tính GST trên giá sau khi trừ điểm; Pacioli chưa xác nhận cách hiểu này. Hãy nhờ kế toán xác nhận, và điều chỉnh các ô nếu đúng như vậy.',
    'gstF5.issue.ledgerDiffers': 'Các tài khoản GST không khớp với GST trên hóa đơn. Ô 6 và 7 là số phát sinh của các tài khoản này, nên gồm cả các bút toán nêu ở phần đối chiếu. Nếu bút toán nào không phải GST của kỳ này, kế toán sẽ loại nó khỏi ô 6 hoặc 7.',
    'gstF5.issue.box13Negative': 'Ô 13 (doanh thu) của kỳ này là {value}: các tài khoản doanh thu giảm nhiều hơn tăng, ví dụ khi các hóa đơn điều chỉnh giảm vượt doanh số bán. IRAS không chấp nhận doanh thu âm: hãy hỏi kế toán cần nhập số nào.',
    'gstF5.issue.accountMissing': 'Hệ thống tài khoản không có tài khoản {account}, nơi Pacioli đọc ô {box}, nên ô {box} bằng 0. Nếu công ty hạch toán GST này vào tài khoản khác, hãy hỏi kế toán số liệu cho ô {box}.',
    'gstF5.csv.label': 'Nội dung',
    'gstF5.csv.inBooks': 'Số trên sổ sách',
    // Issue 120, InvoiceNow slice 1 (its screen): the readiness on the F5 page.
    'gstF5.invoiceNow.status.companyAndDocuments':
      'Chưa sẵn sàng: thông tin công ty bạn và {n} trên {documents} còn thiếu dữ liệu InvoiceNow cần.',
    'gstF5.invoiceNow.status.company':
      'Chưa sẵn sàng: thông tin công ty bạn còn thiếu dữ liệu InvoiceNow cần.',
    'gstF5.invoiceNow.status.documents.other':
      'Chưa sẵn sàng: {count} trên {documents} còn thiếu dữ liệu InvoiceNow cần.',
    'gstF5.invoiceNow.status.documentsTotal.other':
      '{count} hóa đơn bán và mua',
    'gstF5.invoiceNow.status.uncoded.other':
      '{count} hóa đơn bán hoặc mua có dòng chưa có mã GST, nên chưa biết có thuộc phạm vi InvoiceNow hay không.',
    'gstF5.invoiceNow.status.ready.other':
      '{count} hóa đơn bán và mua thuộc phạm vi InvoiceNow có đủ dữ liệu Pacioli kiểm tra. Agent tạo được tệp bán hàng; Pacioli không gửi.',
    'gstF5.invoiceNow.status.readyExcept.other':
      '{count} hóa đơn bán và mua thuộc phạm vi InvoiceNow có đủ dữ liệu Pacioli kiểm tra, trừ {reversed}. Pacioli không gửi tệp nào.',
    'gstF5.invoiceNow.status.readyExcept.reversed.other':
      '{count} chứng từ đã bị điều chỉnh giảm toàn bộ',
    'gstF5.invoiceNow.status.readyExcept.allReversed.other':
      '{count} hóa đơn bán và mua thuộc phạm vi InvoiceNow đều đã bị điều chỉnh giảm toàn bộ, nên không có tệp InvoiceNow nào.',
    'gstF5.invoiceNow.status.none':
      'Không có hóa đơn bán hay mua đã ghi sổ nào trong kỳ này thuộc phạm vi InvoiceNow.',
    'gstF5.invoiceNow.status.alsoUncoded.other':
      'Thêm {count} hóa đơn có dòng chưa có mã GST.',
    'gstF5.invoiceNow.status.seeMissing': 'Xem còn thiếu gì',
    'gstF5.invoiceNow.status.seeDocuments.other': 'Xem',
    'gstF5.invoiceNow.status.readFrom':
      'Đọc từ ngày {date}: chứng từ có ngày trước ngày này không thuộc phạm vi InvoiceNow.',
    'gstF5.invoiceNowData.title': 'Dữ liệu InvoiceNow',
    'gstF5.invoiceNowData.lead':
      'Phần này chỉ kiểm tra dữ liệu. Agent có thể tạo tệp InvoiceNow cho một số chứng từ bán hàng; Pacioli không gửi gì.',
    'gstF5.invoiceNowData.readFrom':
      'Đọc từ ngày {date}: chứng từ có ngày trước ngày này không thuộc phạm vi InvoiceNow.',
    'gstF5.invoiceNowData.company.title': 'Công ty của bạn',
    'gstF5.invoiceNowData.company.addInSettings': 'Thêm trong Cài đặt',
    'gstF5.invoiceNowData.company.askAgent': 'Hãy nhờ agent thêm vào.',
    'gstF5.invoiceNowData.company.ownerAdds': 'Chủ sở hữu thêm thông tin này.',
    'gstF5.invoiceNowData.company.ownerAsksAgent':
      'Chủ sở hữu nhờ agent thêm vào.',
    'gstF5.invoiceNowData.company.peppolWay':
      'Đây là mã mà Access Point InvoiceNow của bạn đăng ký cho công ty: thường là 0195:SGUEN kèm UEN của bạn. Hãy nhờ agent thêm vào.',
    'gstF5.invoiceNowData.company.peppolWayViewer':
      'Đây là mã mà Access Point InvoiceNow của bạn đăng ký cho công ty: thường là 0195:SGUEN kèm UEN của bạn. Chủ sở hữu nhờ agent thêm vào.',
    'gstF5.invoiceNowData.company.peppolFormWay':
      'Đây là mã mà Access Point InvoiceNow của bạn đăng ký cho công ty, theo định dạng của IMDA: thường là 0195:SGUEN kèm UEN của bạn. Hãy nhờ agent đặt lại mã này.',
    'gstF5.invoiceNowData.company.peppolFormWayViewer':
      'Đây là mã mà Access Point InvoiceNow của bạn đăng ký cho công ty, theo định dạng của IMDA: thường là 0195:SGUEN kèm UEN của bạn. Chủ sở hữu nhờ agent đặt lại mã này.',
    'gstF5.invoiceNowData.company.waiting.other':
      '{count} hóa đơn bán và mua chỉ còn chờ những thông tin này.',
    'gstF5.invoiceNowData.correction.title': 'Cần điều chỉnh ({count})',
    'gstF5.invoiceNowData.correction.way':
      'Đã ghi sổ khi còn thiếu, nên không sửa được. Hãy nhờ agent điều chỉnh từng hóa đơn bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới (với hóa đơn mua: một chứng từ trả lại hàng mua và một hóa đơn mua mới), để bạn duyệt.',
    'gstF5.invoiceNowData.correction.wayViewer':
      'Đã ghi sổ khi còn thiếu, nên không sửa được. Agent có thể điều chỉnh từng hóa đơn bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới (với hóa đơn mua: một chứng từ trả lại hàng mua và một hóa đơn mua mới), để chủ sở hữu duyệt.',
    'gstF5.invoiceNowData.correction.wayRate':
      'Đã ghi sổ với thuế suất GST khác thuế suất của mã, nên không sửa được. Hãy nhờ agent điều chỉnh từng hóa đơn bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới (với hóa đơn mua: một chứng từ trả lại hàng mua và một hóa đơn mua mới), để bạn duyệt.',
    'gstF5.invoiceNowData.correction.wayRateViewer':
      'Đã ghi sổ với thuế suất GST khác thuế suất của mã, nên không sửa được. Agent có thể điều chỉnh từng hóa đơn bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới (với hóa đơn mua: một chứng từ trả lại hàng mua và một hóa đơn mua mới), để chủ sở hữu duyệt.',
    'gstF5.invoiceNowData.correction.wayRateMixed':
      'Đã ghi sổ khi còn thiếu hoặc với thuế suất GST khác thuế suất của mã, nên không sửa được. Hãy nhờ agent điều chỉnh từng hóa đơn bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới (với hóa đơn mua: một chứng từ trả lại hàng mua và một hóa đơn mua mới), để bạn duyệt.',
    'gstF5.invoiceNowData.correction.wayRateMixedViewer':
      'Đã ghi sổ khi còn thiếu hoặc với thuế suất GST khác thuế suất của mã, nên không sửa được. Agent có thể điều chỉnh từng hóa đơn bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới (với hóa đơn mua: một chứng từ trả lại hàng mua và một hóa đơn mua mới), để chủ sở hữu duyệt.',
    'gstF5.invoiceNowData.correction.wayPosted':
      'Đã ghi sổ, nên không sửa được. Hãy nhờ agent điều chỉnh từng hóa đơn bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới (với hóa đơn mua: một chứng từ trả lại hàng mua và một hóa đơn mua mới), để bạn duyệt.',
    'gstF5.invoiceNowData.correction.wayPostedViewer':
      'Đã ghi sổ, nên không sửa được. Agent có thể điều chỉnh từng hóa đơn bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới (với hóa đơn mua: một chứng từ trả lại hàng mua và một hóa đơn mua mới), để chủ sở hữu duyệt.',
    'gstF5.invoiceNowData.correction.note':
      'Hãy hỏi kế toán cách điều chỉnh chứng từ này.',
    'gstF5.invoiceNowData.reversed.notYetCredited':
      'Chưa điều chỉnh giảm: {left} trên {total} (đến nay: {notes}).',
    'gstF5.invoiceNowData.reversed.money': '{amount} {currency}',
    'gstF5.invoiceNowData.reversed.count.other':
      '{count} chứng từ đã bị điều chỉnh giảm toàn bộ nên không có tệp InvoiceNow:',
    'gstF5.invoiceNowData.reversed.countUnlisted.other':
      '{count} chứng từ đã bị điều chỉnh giảm toàn bộ nên không có tệp InvoiceNow.',
    'gstF5.invoiceNowData.reversed.creditNotes.other':
      'chứng từ hàng bán trả lại',
    'gstF5.invoiceNowData.reversed.debitNotes.other':
      'chứng từ trả lại hàng mua',
    'gstF5.invoiceNowData.reversed.leavingCredit':
      'Chứng từ hàng bán trả lại {name} của hóa đơn này cũng không có tệp InvoiceNow: {lacks}',
    'gstF5.invoiceNowData.reversed.leavingDebit':
      'Chứng từ trả lại hàng mua {name} của hóa đơn này cũng không có tệp InvoiceNow: {lacks}',
    'gstF5.invoiceNowData.customer.title': 'Kiểm tra khách hàng ({count})',
    'gstF5.invoiceNowData.customer.notes':
      'Hãy hỏi kế toán cách điều chỉnh các chứng từ này.',
    'gstF5.invoiceNowData.customer.showAll': 'Hiện tất cả {count} khách hàng',
    'gstF5.invoiceNowData.customer.showFirst':
      'Chỉ hiện {count} khách hàng đầu',
    'gstF5.invoiceNowData.customer.way':
      'Nếu khách hàng là doanh nghiệp, hãy điều chỉnh từng hóa đơn như trên. Bán cho cá nhân thì hiện chưa cần điều chỉnh: InvoiceNow yêu cầu ít thông tin hơn với cá nhân.',
    'gstF5.invoiceNowData.customer.wayViewer':
      'Nếu khách hàng là doanh nghiệp, từng hóa đơn được điều chỉnh như trên. Bán cho cá nhân thì hiện chưa cần điều chỉnh: InvoiceNow yêu cầu ít thông tin hơn với cá nhân.',
    'gstF5.invoiceNowData.customer.wayAlone':
      'Nếu khách hàng là doanh nghiệp, hãy nhờ agent điều chỉnh từng hóa đơn bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới, để bạn duyệt. Bán cho cá nhân thì hiện chưa cần điều chỉnh: InvoiceNow yêu cầu ít thông tin hơn với cá nhân.',
    'gstF5.invoiceNowData.customer.wayAloneViewer':
      'Nếu khách hàng là doanh nghiệp, agent có thể điều chỉnh từng hóa đơn bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới, để chủ sở hữu duyệt. Bán cho cá nhân thì hiện chưa cần điều chỉnh: InvoiceNow yêu cầu ít thông tin hơn với cá nhân.',
    'gstF5.invoiceNowData.details.title': 'Cần bổ sung thông tin ({count})',
    'gstF5.invoiceNowData.details.way':
      'Hãy nhờ agent bổ sung thông tin còn thiếu. Các chứng từ này sẽ được cập nhật ngay.',
    'gstF5.invoiceNowData.details.waySupplierGst':
      'Hãy nhờ agent thêm số đăng ký GST của từng nhà cung cấp. Các chứng từ này sẽ được cập nhật ngay.',
    'gstF5.invoiceNowData.details.wayViewer':
      'Chủ sở hữu nhờ agent bổ sung các thông tin này.',
    'gstF5.invoiceNowData.details.waySupplierGstViewer':
      'Chủ sở hữu nhờ agent thêm số đăng ký GST của từng nhà cung cấp.',
    'gstF5.invoiceNowData.details.wayNotSigned':
      'Agent không thể bổ sung các thông tin này vào chứng từ đã ghi sổ.',
    'gstF5.invoiceNowData.details.wayNotSignedViewer':
      'Agent không thể bổ sung các thông tin này vào chứng từ đã ghi sổ.',
    // Issue 120 L20: the owner's confirm page has landed, so the owner's
    // lines (details.confirmOwner, confirm.wayOwner) link to it.
    'gstF5.invoiceNowData.details.confirmOwner':
      'Bạn xác nhận UEN này theo hóa đơn gốc; agent không làm được việc này.',
    'gstF5.invoiceNowData.details.confirmViewer':
      'Chủ sở hữu xác nhận UEN này theo hóa đơn gốc.',
    'gstF5.invoiceNowData.details.notSignedConfirm':
      'Thay đổi thông tin khách hàng bây giờ sẽ không áp dụng cho chứng từ này: bạn xác nhận số này trên cùng trang với UEN.',
    'gstF5.invoiceNowData.details.notSignedConfirmViewer':
      'Thay đổi thông tin khách hàng bây giờ sẽ không áp dụng cho chứng từ này: chủ sở hữu xác nhận số này trên cùng trang với UEN.',
    // Issue 120 in1c (Product/UX's as-built S3-1): the older documents
    // whose only lack is the owner's confirmation of the UEN, by party.
    'gstF5.invoiceNowData.confirm.title':
      'Xác nhận UEN của chứng từ cũ ({count})',
    'gstF5.invoiceNowData.confirm.showAll':
      'Hiện tất cả {count} khách hàng và nhà cung cấp',
    'gstF5.invoiceNowData.confirm.showFirst':
      'Chỉ hiện {count} khách hàng và nhà cung cấp đầu',
    'gstF5.invoiceNowData.confirm.suppliers.showAll':
      'Hiện tất cả {count} nhà cung cấp',
    'gstF5.invoiceNowData.confirm.suppliers.showFirst':
      'Chỉ hiện {count} nhà cung cấp đầu',
    'gstF5.invoiceNowData.confirm.wayOwner':
      'Bạn xác nhận từng UEN theo hóa đơn gốc; agent không làm được việc này.',
    'gstF5.invoiceNowData.confirm.wayViewer':
      'Chủ sở hữu xác nhận từng UEN theo hóa đơn gốc.',
    'gstF5.invoiceNowData.confirm.link': 'Xác nhận UEN',
    'gstF5.invoiceNowData.confirm.linkLabel': 'Xác nhận UEN cho {party}',
    'gstF5.invoiceNowData.confirm.rowLack.customer.other':
      'Chưa có UEN của khách hàng: các chứng từ này được ghi sổ trước khi Pacioli lưu UEN.',
    'gstF5.invoiceNowData.confirm.rowLack.supplier.other':
      'Chưa có UEN của nhà cung cấp: các chứng từ này được ghi sổ trước khi Pacioli lưu UEN.',
    'gstF5.invoiceNowData.showAll': 'Hiện tất cả {count}',
    'gstF5.invoiceNowData.showFirst': 'Chỉ hiện {count} mục đầu',
    'gstF5.invoiceNowData.notListed.other':
      'Còn {count} chứng từ chưa được liệt kê ở đây. Agent có thể liệt kê.',
    'gstF5.invoiceNowData.notListedViewer.other':
      'Còn {count} chứng từ chưa được liệt kê ở đây. Agent có thể liệt kê.',
    'gstF5.invoiceNowData.outOfScope':
      'Không thuộc phạm vi InvoiceNow: {count} ({reasons}).',
    'gstF5.invoiceNowData.reasonCount': '{reason} {count}',
    'gstF5.invoiceNowData.reason.outOfScopeSupply':
      'bán hàng ngoài phạm vi GST',
    'gstF5.invoiceNowData.reason.reverseCharge': 'người mua tự tính thuế',
    'gstF5.invoiceNowData.reason.exemptPurchase': 'mua hàng miễn thuế',
    'gstF5.invoiceNowData.reason.outOfScopePurchase':
      'mua hàng ngoài phạm vi GST',
    'gstF5.invoiceNowData.reason.nonRegisteredSupplier':
      'nhà cung cấp chưa đăng ký GST',
    'gstF5.invoiceNowData.reason.blockedInputTax':
      'thuế đầu vào không được khấu trừ',
    'gstF5.invoiceNowData.reason.importPermit': 'giấy phép nhập khẩu',
    'gstF5.invoiceNowData.reason.unknown': 'lý do khác',
    'gstF5.invoiceNowData.notChecked': 'Chưa kiểm tra: {parts}.',
    'gstF5.invoiceNowData.drafts.other': '{count} bản nháp',
    'gstF5.invoiceNowData.cancelled.other': '{count} đã hủy',
    'gstF5.invoiceNowData.lack.companyNoUen': 'Công ty của bạn chưa có UEN.',
    'gstF5.invoiceNowData.lack.companyNoPeppolId':
      'Công ty của bạn chưa có mã Peppol.',
    'gstF5.invoiceNowData.lack.companyPeppolIdForm':
      'Mã Peppol của công ty bạn không đúng định dạng của IMDA.',
    'gstF5.invoiceNowData.lack.companyNoAddress':
      'Công ty của bạn chưa có địa chỉ.',
    'gstF5.invoiceNowData.lack.companyNoAddressFixed':
      'Công ty của bạn chưa có địa chỉ khi chứng từ được ghi sổ.',
    'gstF5.invoiceNowData.lack.companyNoStreet':
      'Địa chỉ công ty của bạn chưa có số nhà, tên đường.',
    'gstF5.invoiceNowData.lack.companyNoStreetFixed':
      'Địa chỉ công ty của bạn chưa có số nhà, tên đường khi chứng từ được ghi sổ.',
    'gstF5.invoiceNowData.lack.companyNoPostalCode':
      'Địa chỉ công ty của bạn chưa có mã bưu chính.',
    'gstF5.invoiceNowData.lack.companyNoPostalCodeFixed':
      'Địa chỉ công ty của bạn chưa có mã bưu chính khi chứng từ được ghi sổ.',
    'gstF5.invoiceNowData.lack.companyNoCountry':
      'Địa chỉ công ty của bạn chưa có quốc gia.',
    'gstF5.invoiceNowData.lack.companyNoCountryFixed':
      'Địa chỉ công ty của bạn chưa có quốc gia khi chứng từ được ghi sổ.',
    'gstF5.invoiceNowData.lack.partyNoName.customer':
      'Chứng từ không ghi khách hàng.',
    'gstF5.invoiceNowData.lack.partyNoAddress.customer':
      'Khách hàng chưa có địa chỉ.',
    'gstF5.invoiceNowData.lack.partyNoAddress.customerFixed':
      'Khách hàng chưa có địa chỉ khi chứng từ được ghi sổ.',
    'gstF5.invoiceNowData.lack.partyNoStreet.customer':
      'Địa chỉ khách hàng chưa có số nhà, tên đường.',
    'gstF5.invoiceNowData.lack.partyNoStreet.customerFixed':
      'Địa chỉ khách hàng chưa có số nhà, tên đường khi chứng từ được ghi sổ.',
    'gstF5.invoiceNowData.lack.partyNoPostalCode.customer':
      'Địa chỉ khách hàng chưa có mã bưu chính.',
    'gstF5.invoiceNowData.lack.partyNoPostalCode.customerFixed':
      'Địa chỉ khách hàng chưa có mã bưu chính khi chứng từ được ghi sổ.',
    'gstF5.invoiceNowData.lack.partyNoCountry.customer':
      'Địa chỉ khách hàng chưa có quốc gia.',
    'gstF5.invoiceNowData.lack.partyNoCountry.customerFixed':
      'Địa chỉ khách hàng chưa có quốc gia khi chứng từ được ghi sổ.',
    'gstF5.invoiceNowData.lack.partyNoName.supplier':
      'Chứng từ không ghi nhà cung cấp.',
    'gstF5.invoiceNowData.lack.partyNoAddress.supplier':
      'Nhà cung cấp chưa có địa chỉ.',
    'gstF5.invoiceNowData.lack.partyNoAddress.supplierFixed':
      'Nhà cung cấp chưa có địa chỉ khi chứng từ được ghi sổ.',
    'gstF5.invoiceNowData.lack.partyNoStreet.supplier':
      'Địa chỉ nhà cung cấp chưa có số nhà, tên đường.',
    'gstF5.invoiceNowData.lack.partyNoStreet.supplierFixed':
      'Địa chỉ nhà cung cấp chưa có số nhà, tên đường khi chứng từ được ghi sổ.',
    'gstF5.invoiceNowData.lack.partyNoPostalCode.supplier':
      'Địa chỉ nhà cung cấp chưa có mã bưu chính.',
    'gstF5.invoiceNowData.lack.partyNoPostalCode.supplierFixed':
      'Địa chỉ nhà cung cấp chưa có mã bưu chính khi chứng từ được ghi sổ.',
    'gstF5.invoiceNowData.lack.partyNoCountry.supplier':
      'Địa chỉ nhà cung cấp chưa có quốc gia.',
    'gstF5.invoiceNowData.lack.partyNoCountry.supplierFixed':
      'Địa chỉ nhà cung cấp chưa có quốc gia khi chứng từ được ghi sổ.',
    'gstF5.invoiceNowData.lack.supplierNoGstNumber':
      'Nhà cung cấp chưa có số đăng ký GST.',
    'gstF5.invoiceNowData.lack.customerGstNumberNotSigned':
      'Số đăng ký GST của khách hàng không được lưu kèm chứng từ khi ghi sổ.',
    'gstF5.invoiceNowData.lack.customerNoGstNumber':
      'Khách hàng chưa có số đăng ký GST, thông tin bắt buộc khi bán hàng theo cơ chế bên mua kê khai.',
    'gstF5.invoiceNowData.lack.noExchangeRate':
      'Chứng từ bằng ngoại tệ nhưng chưa có tỷ giá, nên không tính được tổng tiền bằng SGD.',
    'gstF5.invoiceNowData.lack.lineNoGstCode.other':
      'Dòng {lines} chưa có mã GST.',
    'gstF5.invoiceNowData.lack.lineNotSgGstCode.other':
      'Dòng {lines} dùng mẫu thuế không phải mã GST của IRAS.',
    'gstF5.invoiceNowData.lack.lineNoItemName.other':
      'Dòng {lines} chưa có tên mặt hàng.',
    'gstF5.invoiceNowData.lack.lineNegative.other':
      'Dòng {lines} có đơn giá hoặc số lượng âm; hóa đơn không được có dòng âm.',
    'gstF5.invoiceNowData.lack.partyNoLegalId.customer':
      'Khách hàng chưa có UEN khi chứng từ được ghi sổ.',
    'gstF5.invoiceNowData.lack.partyNoLegalId.supplier':
      'Nhà cung cấp chưa có UEN khi chứng từ được ghi sổ.',
    'gstF5.invoiceNowData.lack.partyLegalIdNotConfirmed.customer':
      'Chưa có UEN của khách hàng: chứng từ được ghi sổ trước khi Pacioli lưu thông tin này.',
    'gstF5.invoiceNowData.lack.partyLegalIdNotConfirmed.supplier':
      'Chưa có UEN của nhà cung cấp: chứng từ được ghi sổ trước khi Pacioli lưu thông tin này.',
    'gstF5.invoiceNowData.lack.noUuid':
      'Chứng từ chưa có UUID, mã mà mọi hóa đơn đã ghi sổ đều phải có. Hãy báo đây là lỗi của Pacioli.',
    'gstF5.invoiceNowData.lack.lineNoUnitCode.other':
      'Dòng {lines} dùng đơn vị tính chưa có mã đơn vị UN/ECE.',
    'gstF5.invoiceNowData.lack.lineRateMismatch.other':
      'Dòng {lines} được ghi sổ với thuế suất GST khác thuế suất của mã. Kế toán sẽ cho biết nên dùng mẫu thuế GST nào khi điều chỉnh.',
    'gstF5.invoiceNowData.lack.lineRateMismatchFact.other':
      'Dòng {lines} được ghi sổ với thuế suất GST khác thuế suất của mã.',
    'gstF5.invoiceNowData.lack.unknown':
      'Còn thiếu một thông tin InvoiceNow cần.',
    // issue 99 (task 99): Schedule C.
    'nav.scheduleC': 'Schedule C',
    'nav.form1120': 'Mẫu 1120',
    'nav.form1120s': 'Mẫu 1120-S',
    'nav.form1065': 'Mẫu 1065',
    'scheduleC.title': 'Schedule C (Mẫu 1040)',
    'scheduleC.preview': 'Bản xem trước: cần một người khai thuế Hoa Kỳ xem lại. Không phải hồ sơ khai thuế. Pacioli không bao giờ nộp tờ khai thuế.',
    'f1120.title': 'Mẫu 1120 (Tờ khai thuế thu nhập công ty Hoa Kỳ)',
    'f1120.formYear': 'Mẫu 1120 {year}: Tờ khai thuế thu nhập công ty Hoa Kỳ',
    'f1120.shortYear': 'Năm tính thuế này có {months} tháng ({from} đến {to}), không phải 12. Người khai thuế của bạn quyết định cách khai.',
    'f1120.notFinal': 'Chưa chốt',
    'f1120.notFinalWhy': 'Tài khoản chưa xếp vào dòng nào: {n}. Dòng 28 chưa chốt cho đến khi từng tài khoản được xếp vào một dòng.',
    'f1120.badDepreciation': 'Nhập số đô la, ví dụ 7000 hoặc 7000.00, hoặc để trống.',
    'f1120.taxDepreciationGiven': 'Dòng 20 dùng khấu hao thuế từ đường liên kết, chỉ cho lần xem này: {amount}. Khấu hao theo sổ sách được đối chiếu trên Schedule M-1 (dòng 5a hoặc 8a).',
    'f1120.useBooksDepreciation': 'Dùng khấu hao theo sổ sách',
    // issue 143 (task set4): the tax depreciation card, saved per year.
    'taxDep.title': 'Khấu hao thuế năm {year}',
    'taxDep.saved': 'Dòng {line} dùng số đã lưu cho năm {year}: {amount}.',
    'taxDep.savedFrom': 'Nguồn: {source} · Lưu ngày {date}',
    'taxDep.fromLink': 'Dòng {line} dùng {amount} từ đường liên kết, chỉ cho lần xem này.',
    'taxDep.fromLinkSaved': 'Số đã lưu cho năm {year} là {amount}.',
    'taxDep.fromLinkNone': 'Chưa lưu số nào cho năm {year}.',
    'taxDep.none': 'Dòng {line} dùng khấu hao theo sổ sách: chưa lưu khấu hao thuế cho năm {year}.',
    'taxDep.useSaved': 'Dùng số đã lưu',
    'taxDep.set': 'Nhập',
    'taxDep.change': 'Thay đổi',
    'taxDep.choose': 'Dòng {line} dùng số nào',
    'taxDep.choiceFigure': 'Một số theo Mẫu 4562',
    'taxDep.choiceBooks': 'Khấu hao theo sổ sách (không lưu số nào)',
    'taxDep.amount': 'Khấu hao thuế',
    'taxDep.amountHelp': 'Khấu hao của năm theo Mẫu 4562, trừ phần đã kê trên Mẫu 1125-A hoặc Mẫu 8825.',
    'taxDep.source': 'Lấy từ đâu',
    'taxDep.sourceExample': 'Mẫu 4562 năm {year}, do người khai thuế lập',
    'taxDep.aaa': 'Lưu số này sẽ thay đổi AAA chuyển sang các năm sau {year}.',
    'taxDep.save': 'Lưu',
    'taxDep.cancel': 'Hủy',
    'taxDep.savedNotice': 'Đã lưu. Cả hai mẫu, bản in, tệp CSV và trợ lý của bạn dùng {amount} cho năm {year} cho đến khi bạn thay đổi.',
    'taxDep.clearedNotice': 'Đã xóa: dòng {line} dùng khấu hao theo sổ sách cho năm {year}. Số trước đó là {amount}, theo {source}.',
    'taxDep.sameNotice': 'Không có gì thay đổi: năm {year} đang dùng đúng số này.',
    'taxDep.needAmount': 'Nhập số đô la, ví dụ 7000 hoặc 7000.00.',
    'taxDep.needSource': 'Hãy ghi số này lấy từ đâu, ví dụ Mẫu 4562 năm {year}.',
    'taxDep.sourceTooLong': 'Phần “lấy từ đâu” tối đa 140 ký tự.',
    'taxDep.notOwner': 'Chỉ chủ doanh nghiệp lưu được số này. Số nhập ở đây chỉ áp dụng cho lần xem này.',
    'taxDep.forThisView': 'Khấu hao thuế cho lần xem này',
    'taxDep.show': 'Xem',
    'taxDep.reason': 'Khấu hao thuế năm {year}, nhập trên trang mẫu',
    'settings.taxDep.title': 'Khấu hao thuế (Mẫu {form})',
    'settings.taxDep.what': 'Lưu trên trang Mẫu {form}, theo từng năm: tổng số trên Mẫu 4562 mà dòng {line} dùng thay cho khấu hao theo sổ sách.',
    'settings.taxDep.value': '{year}: {amount}',
    'settings.taxDep.earlier.other': '(và {count} năm trước)',
    'settings.taxDep.unset': 'Chưa lưu',
    'settings.taxDep.open': 'Mẫu {form}',
    // issue 120 (task cs1): Singapore's Form C-S account lists row.
    'settings.group.lenders': 'Bên cho vay',
    'settings.covenants.intro': 'Những gì mỗi bên cho vay yêu cầu với sổ sách của bạn (các cam kết). Chỉ bạn thay đổi chúng. Báo cáo cho bên cho vay kiểm tra chúng tại cuối tháng bạn chọn, và báo cáo tuần cho biết khi một cam kết không đạt hoặc tiền dự báo xuống dưới mức tối thiểu của bên cho vay.',
    'settings.covenants.title': 'Cam kết với {lender}',
    'settings.covenants.add': 'Thêm cam kết của một bên cho vay',
    'settings.covenants.what': 'Tiền tối thiểu, hệ số thanh toán hiện hành, hệ số thanh toán nhanh, nợ trên vốn chủ sở hữu và hệ số khả năng trả nợ: bên cho vay yêu cầu gì và kiểm tra bao lâu một lần.',
    'settings.covenants.none': 'Chưa thêm',
    'settings.covenants.savedOn': 'Đã lưu {day} ({id})',
    'settings.covenants.lender': 'Bên cho vay',
    'settings.covenants.lenderFixed': 'Tên khác là một bên cho vay khác: hãy thêm như một bên cho vay mới.',
    'settings.covenants.measures': 'Bên cho vay kiểm tra gì',
    'settings.covenants.measuresHelp': 'Đánh dấu từng cam kết trong hợp đồng tín dụng, với mức giới hạn và tần suất kiểm tra.',
    'settings.covenants.measure.minimumCash': 'Tiền tối thiểu',
    'settings.covenants.measure.currentRatio': 'Hệ số thanh toán hiện hành',
    'settings.covenants.measure.quickRatio': 'Hệ số thanh toán nhanh',
    'settings.covenants.measure.debtToEquity': 'Nợ trên vốn chủ sở hữu',
    'settings.covenants.measure.dscr': 'Hệ số khả năng trả nợ (DSCR)',
    'settings.covenants.atLeast': 'ít nhất',
    'settings.covenants.atMost': 'tối đa',
    'settings.covenants.comparatorOf': '{measure}: ít nhất hay tối đa',
    'settings.covenants.thresholdOf': '{measure}: mức giới hạn',
    'settings.covenants.frequencyOf': '{measure}: tần suất kiểm tra',
    'settings.covenants.frequency.monthly': 'kiểm tra hằng tháng',
    'settings.covenants.frequency.quarterly': 'kiểm tra hằng quý',
    'settings.covenants.frequency.annually': 'kiểm tra hằng năm',
    'settings.covenants.basisLabel': 'Nợ trên vốn chủ sở hữu: khoản nợ được tính',
    'settings.covenants.basis.totalLiabilities': 'toàn bộ nợ phải trả',
    'settings.covenants.basis.borrowings': 'chỉ các khoản vay',
    'settings.covenants.unread': 'Không đọc được hệ thống tài khoản. Đóng rồi mở lại dòng này để thử lại.',
    'settings.covenants.otherAccounts': 'Tài khoản khác (không bắt buộc)',
    'settings.covenants.list.loanAccounts': 'Tài khoản vay',
    'settings.covenants.list.interestAccounts': 'Tài khoản chi phí lãi vay',
    'settings.covenants.list.incomeTaxAccounts': 'Tài khoản thuế thu nhập',
    'settings.covenants.list.depreciationAccounts': 'Tài khoản khấu hao',
    'settings.covenants.list.amortisationAccounts': 'Tài khoản phân bổ',
    'settings.covenants.listHelp.loanAccounts': 'Nơi ghi các khoản vay của bên cho vay này.',
    'settings.covenants.listHelp.interestAccounts': 'Nơi ghi chi phí lãi của các khoản vay này.',
    'settings.covenants.listHelp.incomeTaxAccounts': 'Để trống để dùng các tài khoản loại Thuế.',
    'settings.covenants.listHelp.depreciationAccounts': 'Để trống để dùng các tài khoản loại Khấu hao.',
    'settings.covenants.listHelp.amortisationAccounts': 'Chỉ khi bên cho vay cộng lại chi phí phân bổ.',
    'settings.covenants.group': '{name} (nhóm)',
    'settings.covenants.listHelpVn.incomeTaxAccounts': 'Để trống để dùng tài khoản 821 (chi phí thuế thu nhập doanh nghiệp).',
    'settings.covenants.listHelpVn.depreciationAccounts': 'Để trống để dùng tài khoản 214: khấu hao mà mỗi bút toán ghi Có vào 214, đối ứng với chi phí.',
    'settings.covenants.stale': 'Đã lưu nhưng nay không có trong hệ thống tài khoản: {names}. Bỏ đánh dấu hoặc lưu lại mà không có chúng.',
    'settings.covenants.debtService': 'Số phải trả trong 12 tháng tới (không bắt buộc)',
    'settings.covenants.debtServiceHelp': 'Gốc và lãi theo lịch trả nợ của bạn, và ngày bạn khai. Số này được ghi là dự kiến, không lấy từ sổ sách.',
    'settings.covenants.debtServiceAmount': 'Số tiền',
    'settings.covenants.debtServiceOn': 'Ngày khai',
    'settings.covenants.note': 'Ghi chú (không bắt buộc)',
    'settings.covenants.saved': 'Đã lưu ({id}).',
    'settings.covenants.term': '{measure} {comparator} {threshold}, {frequency}',
    'settings.covenants.groupMeaning': 'Một nhóm (ghi “nhóm”) tính mọi tài khoản bên dưới, kể cả tài khoản thêm sau.',
    'settings.covenants.termBasis': '{measure} {comparator} {threshold} ({basis}), {frequency}',
    'settings.covenants.problem.notNumber': 'Nhập một số, ví dụ {example}.',
    'settings.covenants.problem.twoWays': 'Số này đọc được hai cách. Nhập {grouped} nếu là số nguyên, hoặc {decimal} nếu là số thập phân.',
    'settings.covenants.problem.tooManyDecimals': 'Tối đa 6 chữ số thập phân.',
    'settings.covenants.problem.tooLong': 'Số này quá dài.',
    'settings.covenants.readAs': 'Đọc là {value}',
    'settings.covenants.ticked': 'Đã chọn: {names}',
    'settings.covenants.nothingTicked': 'Chưa chọn tài khoản nào',
    'settings.covenants.lineNone': 'Không kiểm tra gì',
    'settings.covenants.lineUnreadable': 'Không đọc được các điều khoản đã lưu nên chưa kiểm tra gì: hãy sửa và lưu lại',
    'settings.covenants.problem.noLender': 'Nhập tên bên cho vay.',
    'settings.covenants.problem.takenLender': 'Bên cho vay này đã có: hãy thay đổi ở dòng của họ.',
    'settings.covenants.problem.notPositive': 'Nhập một số lớn hơn 0, ví dụ {example}.',
    'settings.covenants.problem.needsAccounts': 'Đánh dấu ít nhất một tài khoản trong “{list}”: các cam kết đã chọn cần đọc chúng.',
    'settings.covenants.problem.noDate': 'Nhập ngày bạn khai số phải trả.',
    'settings.covenants.refused.notInChart': '“{name}” nay không có trong hệ thống tài khoản. Bỏ đánh dấu rồi lưu lại.',
    'settings.covenants.refused.rootType': '“{name}” không thể nằm trong “{list}”.',
    'settings.covenants.refused.measureTwice': 'Một cam kết được đánh dấu hai lần.',
    'settings.covenants.refused.basisOnlyDebt': 'Chỉ nợ trên vốn chủ sở hữu mới có cách tính khoản nợ.',
    'settings.covenants.refused.needsAccounts': 'Đánh dấu ít nhất một tài khoản trong “{list}”: các cam kết đã chọn cần đọc chúng.',
    'settings.sgCit.title': 'Danh sách tài khoản cho Form C-S',
    'settings.sgCit.what': 'Những tài khoản mà Phần B của Form C-S cộng lại hoặc loại ra. Trợ lý dùng các danh sách này cho mọi năm, trừ khi bạn dặn khác cho một lần trả lời.',
    'settings.sgCit.line.nonDeductible': 'Không được trừ: {list}',
    'settings.sgCit.line.nonTaxable': 'Không chịu thuế: {list}',
    'settings.sgCit.line.separateSource': 'Nguồn thu nhập riêng: {list}',
    'settings.sgCit.savedOn': '(lưu ngày {date})',
    'settings.sgCit.none': 'không có',
    'settings.sgCit.list.nonDeductible': 'Tài khoản chi phí không được trừ',
    'settings.sgCit.list.nonTaxable': 'Tài khoản thu nhập không chịu thuế',
    'settings.sgCit.list.separateSource': 'Tài khoản thu nhập từ nguồn riêng',
    'settings.sgCit.help.nonDeductible': 'Chi phí mà tờ khai cộng lại (mục 4): tiền phạt, chi phí riêng, chi phí xe biển S, và chi phí tạo ra tiền thuê hay tiền lãi. Không có Tax Expenses: tờ khai đã cộng lại khoản này.',
    'settings.sgCit.help.nonTaxable': 'Thu nhập mà tờ khai loại ra (mục 3), như lãi khi bán tài sản cố định hay khoản trợ cấp không chịu thuế. Chỉ thu nhập ngoài Direct Income.',
    'settings.sgCit.help.separateSource': 'Thu nhập tính thuế như một nguồn riêng (mục 2), bên cạnh tiền lãi, như tiền cho thuê. Chỉ thu nhập ngoài Direct Income.',
    'settings.sgCit.listIn.nonDeductible': 'danh sách không được trừ',
    'settings.sgCit.listIn.nonTaxable': 'danh sách không chịu thuế',
    'settings.sgCit.listIn.separateSource': 'danh sách nguồn riêng',
    'settings.sgCit.inOther': 'Đã ở {list}',
    'settings.sgCit.stale': 'Đã lưu nhưng không còn là tài khoản danh sách này được chứa (đã đổi tên, xóa hoặc chuyển chỗ trong hệ thống tài khoản): {names}.',
    'settings.sgCit.quoted': '“{name}”',
    'settings.sgCit.disabledMark': '{name} (đã tắt)',
    'settings.sgCit.leaveOut': 'Bỏ {names}',
    'settings.sgCit.unread': 'Không đọc được hệ thống tài khoản, nên không thể đánh dấu tài khoản ở đây. Bấm Hủy rồi mở lại để thử lại.',
    'settings.sgCit.noAccounts': 'Hệ thống tài khoản không có tài khoản loại này.',
    'settings.sgCit.saved': 'Đã lưu. Ghi nhận là {id}.',
    'settings.sgCit.refused.notInChart': '“{name}” không còn trong hệ thống tài khoản. Bỏ nó ra, hoặc đánh dấu tài khoản thay cho nó.',
    'settings.sgCit.refused.notExpense': '“{name}” không phải tài khoản chi phí. Danh sách này chỉ gồm tài khoản chi phí.',
    'settings.sgCit.refused.notIncome': '“{name}” không phải tài khoản thu nhập. Danh sách này chỉ gồm tài khoản thu nhập.',
    'settings.sgCit.refused.taxExpenses': '“{name}” là, nằm trong hoặc chứa Tax Expenses, khoản tờ khai đã cộng lại. Đánh dấu tài khoản chi phí khác.',
    'settings.sgCit.refused.directIncome': '“{name}” là, nằm trong hoặc chứa Direct Income, doanh thu từ hoạt động kinh doanh. Đánh dấu tài khoản thu nhập ngoài nhóm này.',
    'settings.sgCit.refused.twoLists': '“{name}” cũng có trong {other}: một tài khoản chỉ ở một danh sách. Bỏ nó khỏi một trong hai danh sách.',
    'f1120.taxDepreciationSaved': 'Dòng 20 dùng khấu hao thuế đã lưu cho năm {year}: {amount}. Khấu hao theo sổ sách được đối chiếu trên Schedule M-1 (dòng 5a hoặc 8a).',
    'f1120.taxDepreciationNone': 'Dòng 20 dùng khấu hao theo sổ sách: chưa lưu hoặc nhập khấu hao thuế cho năm {year}.',
    'f1120s.taxDepreciationSaved': 'Dòng 14 dùng khấu hao thuế đã lưu cho năm {year}: {amount}. Khấu hao theo sổ sách được đối chiếu trên Schedule M-1.',
    'f1120s.taxDepreciationNone': 'Dòng 14 dùng khấu hao theo sổ sách: chưa lưu hoặc nhập khấu hao thuế cho năm {year}.',
    'f1120.page1Title': 'Trang 1: thu nhập và các khoản khấu trừ',
    'f1120.mealsTitle': 'Ăn uống (dòng 26)',
    'f1120.meals': 'Ăn uống: {total}, trong đó {percent}% được khấu trừ ({deductible}); {notDeductible} không được khấu trừ.',
    'f1120.tieTitle': 'Dòng 28 và sổ sách',
    'f1120.tie': 'Thu nhập ròng theo sổ sách là {books}; dòng 28 là {line28}.',
    'f1120.diff.outside': '{account}: {amount}, không bao giờ vào Mẫu 1120.',
    'f1120.diff.meals': 'Ăn uống: {amount}, phần {percent}% không được khấu trừ.',
    'f1120.diff.unmapped': '{account}: {amount}, chưa xếp vào dòng nào.',
    'f1120.diff.any': '{account}: {amount}.',
    'f1120.diff.depreciationMore': 'Khấu hao thuế: nhiều hơn khấu hao theo sổ sách {amount}, nên dòng 28 thấp hơn đúng bằng số đó.',
    'f1120.diff.depreciationLess': 'Khấu hao thuế: ít hơn khấu hao theo sổ sách {amount}, nên dòng 28 cao hơn đúng bằng số đó.',
    'f1120.ties': 'Mọi chênh lệch đều đã được giải thích.',
    'f1120.tieNotFinal': 'Dòng 28 chưa tính các tài khoản chưa xếp vào dòng nào, nên chưa chốt: chỉ chốt khi từng tài khoản đã được xếp vào một dòng.',
    'f1120.tieMiss.more': 'Dòng 28 cao hơn {amount} so với thu nhập ròng theo sổ sách cộng các chênh lệch đã nêu, và phần này chưa được giải thích.',
    'f1120.tieMiss.less': 'Dòng 28 thấp hơn {amount} so với thu nhập ròng theo sổ sách cộng các chênh lệch đã nêu, và phần này chưa được giải thích.',
    'f1120.unmappedTitle': 'Tài khoản chưa xếp vào dòng nào',
    'f1120.unmappedWhy': 'Pacioli không đoán các tài khoản này. Hãy nhờ tác nhân của bạn xếp từng tài khoản vào một dòng, hoặc để người khai thuế quyết định.',
    'f1120.outsideTitle': 'Không bao giờ vào Mẫu 1120',
    'f1120.schedulesTitle': 'Các phụ lục bắt buộc',
    'f1120.schedules.required': 'Bắt buộc có Schedule L, M-1 và M-2.',
    'f1120.schedules.small': 'Tổng doanh thu và tổng tài sản đều dưới {limit}: câu 13 của Schedule K là Có, và không bắt buộc Schedule L, M-1, M-2 (vẫn hiển thị). Câu 13 hỏi các khoản chia bằng tiền trong năm, {cash}, và giá trị sổ sách của các khoản chia bằng tài sản, {property}.',
    'f1120.schedules.m3': 'Tổng tài sản cuối năm từ {limit} trở lên: bắt buộc Schedule M-3 thay cho Schedule M-1, và bắt buộc Schedule L, M-2. Pacioli không lập Schedule M-3.',
    'f1120.scheduleLTitle': 'Schedule L: bảng cân đối kế toán theo sổ sách',
    'f1120.col.beginning': 'Đầu năm',
    'f1120.col.end': 'Cuối năm',
    'f1120.net': 'ròng {amount}',
    'f1120.lTies': 'Tổng tài sản bằng tổng nợ phải trả và vốn chủ sở hữu ở cả hai thời điểm.',
    'f1120.scheduleM1Title': 'Schedule M-1: từ sổ sách sang tờ khai',
    'f1120.m3Instead': 'Công ty này nộp Schedule M-3 thay thế; Pacioli không lập M-3.',
    'f1120.onLine': 'Dòng {line}: {amount}',
    'f1120.onScheduleLine': '{schedule}, dòng {line}: {amount}',
    'f1120.onScheduleColumn': '{schedule}, cột ({column}): {amount}',
    'f1120.m1Ties': 'Dòng 10 bằng dòng 28 trang 1.',
    'f1120.m1Miss.more': 'Dòng 10 cao hơn dòng 28 trang 1 là {amount}.',
    'f1120.m1Miss.less': 'Dòng 10 thấp hơn dòng 28 trang 1 là {amount}.',
    'f1120.m1Unmapped': 'Các tài khoản chưa xếp vào dòng nào có trong thu nhập theo sổ sách nhưng không có trên trang 1: hãy chọn dòng cho chúng.',
    'f1120.scheduleM2Title': 'Schedule M-2: lợi nhuận giữ lại chưa phân bổ',
    'f1120.m2Item': 'Dòng {line}: {date}, {account}, {amount} ({reference})',
    'f1120.m2NotCounted': 'Không tính trong năm nay',
    'f1120.m2Ties': 'Dòng 8 bằng dòng 25 Schedule L cuối năm.',
    'f1120.m2Miss.more': 'Dòng 8 cao hơn dòng 25 Schedule L cuối năm là {amount}.',
    'f1120.m2Miss.less': 'Dòng 8 thấp hơn dòng 25 Schedule L cuối năm là {amount}.',
    'f1120.fromLastYearTitle': 'Công bố trước năm nay, trả trong năm nay',
    'f1120.payment': '{date}: {amount} ({reference})',
    'f1120.estimatedTitle': 'Thuế ước tính đã nộp (Schedule J, dòng 14)',
    'f1120.noTaxAccount': 'Chưa có tài khoản thuế thu nhập liên bang nào được chỉ định, nên không khoản nộp nào được tính: hãy hỏi tác nhân của bạn tài khoản nào giữ khoản này.',
    'f1120.afterFourth': 'sau kỳ thứ 4',
    'f1120.installmentN': 'kỳ {n}',
    'f1120.installmentLine': 'Kỳ {n}: hạn {due}, đã nộp {paid}',
    'f1120.movedFrom': 'Trên mẫu in là {printed}; dời qua cuối tuần hoặc ngày lễ.',
    'f1120.estimatedTotal': 'Dòng 14: {amount}',
    'f1120.earlierYearTitle': 'Nộp cho thuế của năm trước: không thuộc dòng 14',
    'f1120.toExpenseTitle': 'Ghi thẳng vào chi phí: không thuộc dòng 14',
    'f1120.toExpenseWhy': 'Khoản nộp ghi vào chi phí không được đọc là khoản nộp thuế ước tính. Hãy chuyển nó sang một tài khoản tài sản như Prepaid Federal Income Tax, hoặc để người khai thuế nhập.',
    'f1120.preparer.lines-29a-36': 'Dòng 29a đến 36',
    'f1120.preparer.schedule-j-line-13': 'Schedule J, dòng 13',
    'f1120.preparer.form-2220': 'Mẫu 2220 (Schedule J, dòng 14)',
    'f1120.preparer.form-4562': 'Mẫu 4562',
    'f1120.preparer.distribution-never-declared': 'Tính là cổ tức, chưa từng công bố chia',
    'f1120.preparer.schedule-m2-line-1': 'Chuyển từ tờ khai năm trước',
    'f1120.preparer.charitable-limit': 'Giới hạn khoản đóng góp từ thiện',
    'f1120.preparer.form-1125-a': 'Mẫu 1125-A',
    'f1120.preparer.form-1125-e': 'Mẫu 1125-E',
    'f1120.preparer.loans-due-within-a-year': 'Khoản vay đến hạn trong vòng một năm (Schedule L, dòng 17 và 20)',
    'f1120.preparer.meals-exceptions': 'Ngoại lệ về chi phí ăn uống',
    'f1120.preparer.short-tax-year': 'Năm tính thuế ngắn',
    'f1120.preparer.stock-distributions': 'Phân phối bằng cổ phiếu',
    'f1120.refused.typeOn': 'Mẫu 1120 dành cho công ty C (C corporation) tại Hoa Kỳ vào ngày cuối của năm tính thuế. Vào {date}, loại hình tổ chức của công ty này là {type}.',
    'f1120.refused.typeLastDay': 'Mẫu 1120 dành cho công ty C (C corporation) tại Hoa Kỳ vào ngày cuối của năm tính thuế. Vào ngày đó, loại hình tổ chức của công ty này là {type}.',
    'f1120.refused.noType': 'chưa đặt',
    'f1120.refused.itsReturn': 'Tờ khai của công ty là',
    'f1120.refused.ifWrong': 'Nếu loại hình đó sai, chủ sở hữu sửa trong Cài đặt.',
    'f1120.refused.later': 'IRS chưa công bố Mẫu 1120 năm {year}; Pacioli sẽ bổ sung khi có. Hãy chọn {years}.',
    'f1120.refused.earlier': 'Pacioli chỉ có Mẫu 1120 cho năm {years}: các dòng và quy tắc lấy từ mẫu và hướng dẫn của IRS cho năm đó. Hãy chọn {years}.',
    'f1120.refused.noFiscalYear': 'Không có năm tài chính nào của công ty này bắt đầu trong năm {year}, nên không có Mẫu 1120 cho năm đó: tờ khai tính theo năm dương lịch hoặc năm tài chính bắt đầu trong năm ấy.',
    'f1120.line.1a': 'Tổng doanh thu hoặc doanh số bán',
    'f1120.line.1b': 'Hàng bán bị trả lại và giảm giá',
    'f1120.line.1c': 'Số dư: dòng 1a trừ dòng 1b',
    'f1120.line.2': 'Giá vốn hàng bán (kèm Mẫu 1125-A)',
    'f1120.line.3': 'Lợi nhuận gộp: dòng 1c trừ dòng 2',
    'f1120.line.4': 'Cổ tức và các khoản tính gộp (Schedule C, dòng 23)',
    'f1120.line.5': 'Tiền lãi',
    'f1120.line.6': 'Tổng tiền cho thuê',
    'f1120.line.7': 'Tổng tiền bản quyền',
    'f1120.line.8': 'Thu nhập ròng từ lãi vốn (kèm Schedule D (Mẫu 1120))',
    'f1120.line.9': 'Lãi (lỗ) ròng từ Mẫu 4797, Phần II, dòng 17 (kèm Mẫu 4797)',
    'f1120.line.10': 'Thu nhập khác (xem hướng dẫn, kèm bảng kê)',
    'f1120.line.11': 'Tổng thu nhập: cộng dòng 3 đến dòng 10',
    'f1120.line.12': 'Thù lao cán bộ quản lý (xem hướng dẫn, kèm Mẫu 1125-E)',
    'f1120.line.13': 'Tiền lương và tiền công (trừ các khoản tín dụng việc làm)',
    'f1120.line.14': 'Sửa chữa và bảo trì',
    'f1120.line.15': 'Nợ khó đòi',
    'f1120.line.16': 'Tiền thuê',
    'f1120.line.17': 'Thuế và lệ phí giấy phép',
    'f1120.line.18': 'Tiền lãi vay (xem hướng dẫn)',
    'f1120.line.19': 'Đóng góp từ thiện',
    'f1120.line.20': 'Khấu hao theo Mẫu 4562 chưa kê trên Mẫu 1125-A hay nơi khác của tờ khai (kèm Mẫu 4562)',
    'f1120.line.21': 'Khấu hao tài nguyên',
    'f1120.line.22': 'Quảng cáo',
    'f1120.line.23': 'Quỹ hưu trí, chia lợi nhuận và các quỹ tương tự',
    'f1120.line.24': 'Chương trình phúc lợi cho nhân viên',
    'f1120.line.25': 'Khoản khấu trừ cho tòa nhà thương mại tiết kiệm năng lượng (kèm Mẫu 7205)',
    'f1120.line.26': 'Các khoản khấu trừ khác (kèm bảng kê)',
    'f1120.line.27': 'Tổng các khoản khấu trừ: cộng dòng 12 đến dòng 26',
    'f1120.line.28': 'Thu nhập chịu thuế trước khấu trừ lỗ hoạt động ròng và các khoản khấu trừ đặc biệt: dòng 11 trừ dòng 27',
    'f1120.line.29a': 'Khấu trừ lỗ hoạt động ròng (xem hướng dẫn)',
    'f1120.line.29b': 'Các khoản khấu trừ đặc biệt (Schedule C, dòng 24)',
    'f1120.line.29c': 'Cộng dòng 29a và 29b',
    'f1120.line.30': 'Thu nhập chịu thuế: dòng 28 trừ dòng 29c',
    'f1120.line.31': 'Tổng số thuế (Schedule J, dòng 12)',
    'f1120.line.32': 'Kỳ đầu tiên của nghĩa vụ thuế ròng áp dụng theo mục 1062',
    'f1120.line.33': 'Tổng các khoản đã nộp, tín dụng và nghĩa vụ thuế ròng áp dụng theo mục 1062 (Schedule J, dòng 23)',
    'f1120.line.34': 'Tiền phạt thuế ước tính',
    'f1120.line.35': 'Số tiền còn nợ',
    'f1120.line.36': 'Số nộp thừa',
    'f1120s.title': 'Mẫu 1120-S (Tờ khai thuế thu nhập của công ty S tại Hoa Kỳ)',
    'f1120s.formYear': 'Mẫu 1120-S {year}: Tờ khai thuế thu nhập của công ty S tại Hoa Kỳ',
    'f1120s.taxDepreciationGiven': 'Dòng 14 dùng khấu hao thuế từ đường liên kết, chỉ cho lần xem này: {amount}. Khấu hao theo sổ sách được đối chiếu trên Schedule M-1.',
    'f1120s.notFinalWhy': 'Tài khoản chưa xếp vào dòng nào: {n}. Dòng 22 và dòng 18 của Schedule K chưa chốt cho đến khi từng tài khoản được xếp vào một dòng.',
    'f1120s.mealsTitle': 'Ăn uống (dòng 20)',
    'f1120s.kTitle': 'Schedule K: các khoản chia theo tỷ lệ cho cổ đông',
    'f1120s.tieTitle': 'Dòng 18 của Schedule K và sổ sách',
    'f1120s.tie': 'Thu nhập ròng theo sổ sách là {books}; dòng 18 của Schedule K là {line18}.',
    'f1120s.diff.outside': '{account}: {amount}, không bao giờ vào dòng 18.',
    'f1120s.diff.nondeductible': 'Chi phí không được khấu trừ: {amount} (dòng 16c của Schedule K), có trong sổ sách nhưng không vào dòng 18.',
    'f1120s.diff.taxExempt': 'Thu nhập được miễn thuế: {amount} (dòng 16a của Schedule K), có trong sổ sách nhưng không vào dòng 18.',
    'f1120s.diff.depreciationMore': 'Khấu hao thuế: nhiều hơn khấu hao theo sổ sách {amount}, nên dòng 18 thấp hơn đúng bằng số đó.',
    'f1120s.diff.depreciationLess': 'Khấu hao thuế: ít hơn khấu hao theo sổ sách {amount}, nên dòng 18 cao hơn đúng bằng số đó.',
    'f1120s.tieNotFinal': 'Dòng 18 chưa tính các tài khoản chưa xếp vào dòng nào, nên chưa chốt: chỉ chốt khi từng tài khoản đã được xếp vào một dòng.',
    'f1120s.tieMiss.more': 'Dòng 18 của Schedule K cao hơn {amount} so với thu nhập ròng theo sổ sách cộng các chênh lệch đã nêu, và phần này chưa được giải thích.',
    'f1120s.tieMiss.less': 'Dòng 18 của Schedule K thấp hơn {amount} so với thu nhập ròng theo sổ sách cộng các chênh lệch đã nêu, và phần này chưa được giải thích.',
    'f1120s.outsideTitle': 'Không bao giờ vào Mẫu 1120-S',
    'f1120s.schedules.small': 'Tổng doanh thu và tổng tài sản đều dưới {limit}: câu hỏi {question} của Schedule B là Có, và không bắt buộc Schedule L, M-1 (vẫn hiển thị). Bắt buộc có Schedule M-2.',
    'f1120s.m1Ties': 'Dòng 8 bằng dòng 18 của Schedule K.',
    'f1120s.m1Miss.more': 'Dòng 8 cao hơn dòng 18 của Schedule K là {amount}.',
    'f1120s.m1Miss.less': 'Dòng 8 thấp hơn dòng 18 của Schedule K là {amount}.',
    'f1120s.m1Unmapped': 'Các tài khoản chưa xếp vào dòng nào có trong thu nhập theo sổ sách nhưng không có trong dòng 18 của Schedule K: hãy chọn dòng cho chúng.',
    'f1120s.m2Title': 'Schedule M-2: tài khoản điều chỉnh lũy kế và các tài khoản khác',
    'f1120s.m2ColA': 'Cột (a), AAA',
    'f1120s.m2OtherColumns': 'Cột (b) đến (d): thu nhập đã chịu thuế trước đây, lợi nhuận tích lũy, các điều chỉnh khác.',
    'f1120s.opening.stated': 'Dòng 1 theo số chủ doanh nghiệp đã khai: {amount}.',
    'f1120s.opening.rolled': 'Dòng 1 là dòng 8 của năm trước: {amount}.',
    'f1120s.opening.firstSYear': 'Dòng 1 là 0: năm đầu tiên là công ty S.',
    'f1120s.opening.unknown': 'Chưa biết dòng 1: chủ doanh nghiệp khai AAA đầu năm trong Cài đặt, ở thẻ Công ty S.',
    'f1120s.opening.open': 'Khai AAA đầu năm',
    'f1120s.distTitle': 'Các khoản phân phối trong năm',
    'f1120s.dist': '{date}: {amount}, {kind}, cho {party} ({reference})',
    'f1120s.distNoParty': '{date}: {amount}, {kind}, không ghi cổ đông ({reference})',
    'f1120s.distKind.cash': 'tiền',
    'f1120s.distKind.property': 'tài sản',
    'f1120s.distKind.stock': 'cổ phần',
    'f1120s.k1Title': 'Schedule K-1: phần của từng cổ đông',
    'f1120s.k1None': 'Chưa có K-1: cổ đông chưa được ghi nhận cho mọi ngày trong năm.',
    'f1120s.k1Share': 'Phần trong năm: {percent}% ({days} cổ phần-ngày: số cổ phần nắm giữ × số ngày).',
    'f1120s.k1Box': 'Ô {box}',
    'f1120s.k1Distributions': 'Ô 16 mã D (phân phối): {amount}',
    'f1120s.checksTitle': 'Kiểm tra phân phối cho người khai thuế',
    'f1120s.checks.statePayroll': 'Khai mã bảng lương của họ',
    'f1120s.refused.typeOn': 'Mẫu 1120-S dành cho công ty S tại Hoa Kỳ trong suốt năm tính thuế. Vào {date}, loại hình tổ chức của công ty này là {type}.',
    'f1120s.refused.notUs': 'Mẫu 1120-S dành cho công ty S tại Hoa Kỳ; công ty này không phải công ty Hoa Kỳ.',
    'f1120s.refused.ended': 'Tư cách công ty S đã chấm dứt trong năm tính thuế này. Năm chấm dứt tư cách công ty S gồm hai năm tính thuế ngắn; việc này do người khai thuế xử lý.',
    'f1120s.refused.fromInside': 'Công ty là công ty S từ {date}, trong năm tính thuế này. Lựa chọn công ty S có hiệu lực từ đầu một năm tính thuế, nên người khai thuế cần kiểm tra ngày đó.',
    'f1120s.refused.fromLater': 'Công ty là công ty S từ {date}: hãy chọn năm {year} hoặc sau đó.',
    'f1120s.refused.later': 'IRS chưa công bố Mẫu 1120-S năm {year}; Pacioli sẽ bổ sung khi có. Hãy chọn {years}.',
    'f1120s.refused.earlier': 'Pacioli chỉ có Mẫu 1120-S cho năm {years}: các dòng và quy tắc lấy từ mẫu và hướng dẫn của IRS cho năm đó. Hãy chọn {years}.',
    'f1120s.refused.noFiscalYear': 'Không có năm tài chính nào của công ty này bắt đầu trong năm {year}, nên không có Mẫu 1120-S cho năm đó: tờ khai tính theo năm dương lịch hoặc năm tài chính bắt đầu trong năm ấy.',
    'f1065.title': 'Mẫu 1065 (Tờ khai thu nhập của công ty hợp danh tại Hoa Kỳ)',
    'f1065.formYear': 'Mẫu 1065 {year}: Tờ khai thu nhập của công ty hợp danh tại Hoa Kỳ',
    'f1065.notFinalWhy': 'Tài khoản chưa xếp vào dòng nào: {n}. Dòng 23 và K-1 của các thành viên chưa chốt cho đến khi từng tài khoản được xếp vào một dòng.',
    'f1065.checksTitle': 'Kiểm tra các số liệu này',
    'f1065.check.box1Total': 'Ô 1 không cộng bằng dòng 23',
    'f1065.check.itemLTotal': 'Mục L không khớp với vốn theo sổ sách',
    'f1065.check.m1Tie': 'Schedule M-1 không khớp',
    'f1065.check.capitalStock': 'Vốn cổ phần hoặc cổ tức trong công ty hợp danh',
    'f1065.check.capitalNotNamed': 'Dòng vốn không ghi tên thành viên',
    'f1065.check.drawingsNotNamed': 'Dòng rút vốn không ghi tên thành viên',
    'f1065.check.gpNotNamed': 'Khoản thanh toán bảo đảm không ghi tên thành viên',
    'f1065.check.notAPartner': '{partner} không phải là thành viên đã ghi nhận',
    'f1065.check.agentDrafts': 'Agent của bạn có thể soạn bút toán sửa để bạn phê duyệt.',
    'f1065.mealsTitle': 'Ăn uống (dòng {line})',
    'f1065.kTitle': 'Schedule K: các khoản chia cho thành viên',
    'f1065.analysisTitle': 'Phân tích thu nhập (lỗ) ròng',
    'f1065.analysis.line1': 'Dòng 1, thu nhập (lỗ) ròng: {amount}',
    'f1065.analysis.generalPartners': 'Dòng 2, thành viên hợp danh: {amount}',
    'f1065.analysis.limitedPartners': 'Dòng 2, thành viên góp vốn: {amount}',
    'f1065.analysis.llcMembers': 'Dòng 2, thành viên LLC: {amount}',
    'f1065.tieTitle': 'Dòng 1 của Phân tích thu nhập ròng và sổ sách',
    'f1065.tie': 'Thu nhập ròng theo sổ sách là {books}; dòng 1 của Phân tích thu nhập ròng là {line1}.',
    'f1065.diff.guaranteedPayments': 'Khoản thanh toán bảo đảm: {amount}, là chi phí trong sổ sách và là khoản của thành viên ở dòng 1.',
    'f1065.diff.outside': '{account}: {amount}, không bao giờ vào dòng 1.',
    'f1065.diff.nondeductible': 'Chi phí không được khấu trừ: {amount}, có trong sổ sách nhưng không vào dòng 1.',
    'f1065.diff.taxExempt': 'Thu nhập được miễn thuế: {amount}, có trong sổ sách nhưng không vào dòng 1.',
    'f1065.diff.unmapped': '{account}: {amount}, chưa xếp vào dòng nào.',
    'f1065.tieNotFinal': 'Dòng 1 chưa tính các tài khoản chưa xếp vào dòng nào, nên chưa chốt: chỉ chốt khi từng tài khoản đã được xếp vào một dòng.',
    'f1065.tieMiss.more': 'Dòng 1 cao hơn {amount} so với thu nhập ròng theo sổ sách cộng các chênh lệch đã nêu, và phần này chưa được giải thích.',
    'f1065.tieMiss.less': 'Dòng 1 thấp hơn {amount} so với thu nhập ròng theo sổ sách cộng các chênh lệch đã nêu, và phần này chưa được giải thích.',
    'f1065.outsideTitle': 'Không bao giờ vào Mẫu 1065',
    'f1065.q4Title': 'Schedule B, câu hỏi 4: công ty hợp danh nhỏ',
    'f1065.q4.a': '(a) Tổng doanh thu {amount}, dưới {limit}: đạt.',
    'f1065.q4.aNot': '(a) Tổng doanh thu {amount}, không dưới {limit}: không đạt.',
    'f1065.q4.b': '(b) Tổng tài sản {amount}, dưới {limit}: đạt.',
    'f1065.q4.bNot': '(b) Tổng tài sản {amount}, không dưới {limit}: không đạt.',
    'f1065.m3.required': 'Schedule M-3: bắt buộc.',
    'f1065.m3.notRequired': 'Schedule M-3: không bắt buộc.',
    'f1065.m1Ties': 'Dòng 9 bằng dòng 1 của Phân tích thu nhập ròng.',
    'f1065.m1Miss.more': 'Dòng 9 cao hơn dòng 1 của Phân tích thu nhập ròng là {amount}.',
    'f1065.m1Miss.less': 'Dòng 9 thấp hơn dòng 1 của Phân tích thu nhập ròng là {amount}.',
    'f1065.m2Title': 'Schedule M-2: tài khoản vốn của các thành viên',
    'f1065.m2ItemsTitle': 'Các khoản tạo nên các dòng',
    'f1065.m2Item': '{date}: dòng {line}, {amount}, {party} ({reference})',
    'f1065.m2ItemNoParty': '{date}: dòng {line}, {amount} ({reference})',
    'f1065.m2ItemNoReference': '{date}: dòng {line}, {amount}',
    'f1065.m2ItemPartyNoReference': '{date}: dòng {line}, {amount}, {party}',
    'f1065.m2Ties': 'Dòng 9 bằng dòng 21 của Schedule L (vốn của các thành viên).',
    'f1065.m2Miss.more': 'Dòng 9 cao hơn dòng 21 của Schedule L là {amount}.',
    'f1065.m2Miss.less': 'Dòng 9 thấp hơn dòng 21 của Schedule L là {amount}.',
    'f1065.k1Title': 'Schedule K-1, cho từng thành viên',
    'f1065.k1.notRecorded': 'Chưa ghi nhận là thành viên',
    'f1065.k1.itemJ': 'Mục J: tỷ lệ lãi, lỗ và vốn',
    'f1065.k1.capital': 'Vốn',
    'f1065.k1.selfEmployment': 'Ô 14, mã A (thu nhập tự doanh): {amount}',
    'f1065.k1.selfEmploymentListed': 'Ô 14, mã A (thu nhập tự doanh): do người khai thuế xác định',
    'f1065.k1.itemL': 'Mục L: tài khoản vốn của thành viên (số liệu sổ sách)',
    'f1065.itemL.beginning': 'Vốn đầu năm',
    'f1065.itemL.contributed': 'Vốn góp trong năm',
    'f1065.itemL.currentYear': 'Thu nhập (lỗ) ròng năm nay',
    'f1065.itemL.otherChange': 'Tăng (giảm) khác',
    'f1065.itemL.withdrawals': 'Rút vốn và phân phối',
    'f1065.itemL.ending': 'Vốn cuối năm',
    'f1065.itemL.perBooks': 'Theo sổ sách',
    'f1065.preparer.tax-basis-capital': 'Vốn theo cơ sở thuế',
    'f1065.preparer.special-allocations': 'Phân bổ đặc biệt',
    'f1065.preparer.liabilities-and-built-in-gain': 'Nợ phải trả và lãi tiềm ẩn',
    'f1065.preparer.other-schedules': 'Các phụ lục khác',
    'f1065.preparer.due-date': 'Hạn nộp',
    'f1065.preparer.self-employment': 'Thu nhập tự doanh',
    'f1065.preparer.health-insurance': 'Bảo hiểm y tế của thành viên',
    'f1065.preparer.varying-interests': 'Tỷ lệ của thành viên thay đổi trong năm',
    'f1065.preparer.property-distribution': 'Phân phối bằng tài sản',
    'f1065.preparer.property-contribution': 'Tài sản góp vốn',
    'f1065.preparer.drawings-still-owed': 'Còn nợ thành viên vào cuối năm',
    'f1065.preparer.earlier-years-not-closed': 'Các năm trước chưa khóa sổ',
    'f1065.preparer.form-1125-a': 'Mẫu 1125-A (giá vốn hàng bán)',
    'f1065.preparer.form-4562': 'Mẫu 4562 (khấu hao)',
    'f1065.preparer.meals-exceptions': 'Ngoại lệ về chi phí ăn uống',
    'f1065.preparer.short-tax-year': 'Năm tính thuế ngắn',
    'f1065.refused.typeOn': 'Mẫu 1065 dành cho công ty hợp danh tại Hoa Kỳ trong mọi ngày của năm tính thuế. Vào ngày {date}, loại hình tổ chức của công ty này là {type}.',
    'f1065.refused.notUs': 'Mẫu 1065 dành cho công ty hợp danh tại Hoa Kỳ; công ty này không phải là công ty Hoa Kỳ.',
    'f1065.refused.later': 'IRS chưa công bố Mẫu 1065 năm {year}; Pacioli sẽ bổ sung khi có. Hãy chọn {years}.',
    'f1065.refused.earlier': 'Pacioli chỉ có Mẫu 1065 cho {years}: các dòng và quy tắc lấy từ mẫu và hướng dẫn của IRS năm đó. Hãy chọn {years}.',
    'f1065.refused.noFiscalYear': 'Không có năm tài chính nào của công ty này bắt đầu trong năm {year}, nên không có Mẫu 1065 cho năm đó: tờ khai bao gồm năm dương lịch hoặc năm tài chính bắt đầu trong năm đó.',
    // task u126 (Product/UX u126 B-S3-3): the year's split, on Form 1065.
    'f1065.alloc.interim': 'Cách chia năm {year}: tại mỗi lần thay đổi tỷ lệ (khóa sổ tạm thời).',
    'f1065.alloc.proration': 'Cách chia năm {year}: theo số ngày, như các thành viên đã chọn bằng văn bản ngày {date}.',
    'f1065.alloc.change': 'Thay đổi trong Cài đặt',
    'f1120s.preparer.lines-23a-28': 'Thuế và các khoản đã nộp (dòng 23a–28)',
    'f1120s.preparer.m2-columns-b-d': 'Schedule M-2, cột (b)–(d)',
    'f1120s.preparer.meals-exceptions': 'Ngoại lệ về ăn uống',
    'f1120s.preparer.property-distributions': 'Phân phối bằng tài sản',
    'f1120s.preparer.distributions-not-named': 'Phân phối không ghi cổ đông',
    'f1120s.preparer.distributions-declared-not-paid': 'Đã công bố, chưa trả đến cuối năm',
    'f1120s.preparer.distributions-declared-before': 'Công bố trước năm, trả trong năm',
    'f1120s.preparer.distribution-counted-earlier': 'Công bố trong năm, trả trong một năm trước',
    'f1120s.preparer.distributions-paid-over-declared': 'Trả nhiều hơn số đã công bố',
    'f1120s.preparer.distributions-paid-over-declared-unnamed': 'Trả nhiều hơn số đã công bố, không ghi tên ai',
    'f1120s.preparer.opening-owed-to-shareholders': 'Còn nợ cổ đông vào đầu năm',
    'f1120s.preparer.net-negative-adjustment': 'Điều chỉnh âm ròng',
    'f1120s.preparer.shareholder-loans': 'Khoản cho cổ đông vay',
    'f1120s.preparer.shareholder-payable-debit': 'Số dư nợ của cổ đông trên khoản phải trả: tạm ứng hay cho vay?',
    'f1120s.preparer.shareholder-tax-paid': 'Thuế đã nộp thay cổ đông',
    'f1120s.preparer.stock-movements': 'Cổ phần phát hành hoặc mua lại',
    'f1120s.preparer.section-1377a2-election': 'Lựa chọn theo mục 1377(a)(2)',
    'f1120s.preparer.short-tax-year': 'Năm tính thuế ngắn',
    'f1120s.preparer.capital-gains': 'Lãi vốn (Schedule D)',
    'f1120s.preparer.rental-real-estate': 'Bất động sản cho thuê (Mẫu 8825)',
    'f1120s.preparer.form-4562': 'Khấu hao (Mẫu 4562)',
    'f1120s.preparer.form-1125-a': 'Giá vốn hàng bán (Mẫu 1125-A)',
    'f1120s.preparer.form-1125-e': 'Thù lao cán bộ quản lý (Mẫu 1125-E)',
    'f1120s.preparer.distribution-returned': 'Khoản phân phối được hoàn lại',
    'f1120s.preparer.c-year-dividend-returned': 'Cổ tức năm C được hoàn lại',
    'f1120s.line.1a': 'Tổng doanh thu hoặc doanh số bán',
    'f1120s.line.1b': 'Hàng bán bị trả lại và giảm giá',
    'f1120s.line.1c': 'Số dư: dòng 1a trừ dòng 1b',
    'f1120s.line.2': 'Giá vốn hàng bán (kèm Mẫu 1125-A)',
    'f1120s.line.3': 'Lợi nhuận gộp: dòng 1c trừ dòng 2',
    'f1120s.line.4': 'Lãi (lỗ) ròng từ Mẫu 4797, Phần II, dòng 17 (kèm Mẫu 4797)',
    'f1120s.line.5': 'Thu nhập (lỗ) khác (xem hướng dẫn, kèm bảng kê)',
    'f1120s.line.6': 'Tổng thu nhập (lỗ): cộng dòng 3 đến dòng 5',
    'f1120s.line.7': 'Thù lao cán bộ quản lý (xem hướng dẫn, kèm Mẫu 1125-E)',
    'f1120s.line.8': 'Tiền lương và tiền công (trừ các khoản tín dụng việc làm)',
    'f1120s.line.9': 'Sửa chữa và bảo trì',
    'f1120s.line.10': 'Nợ khó đòi',
    'f1120s.line.11': 'Tiền thuê',
    'f1120s.line.12': 'Thuế và lệ phí giấy phép',
    'f1120s.line.13': 'Tiền lãi vay (xem hướng dẫn)',
    'f1120s.line.14': 'Khấu hao theo Mẫu 4562 chưa kê trên Mẫu 1125-A hay nơi khác của tờ khai (kèm Mẫu 4562)',
    'f1120s.line.15': 'Khấu hao tài nguyên (không khấu trừ phần dầu khí)',
    'f1120s.line.16': 'Quảng cáo',
    'f1120s.line.17': 'Quỹ hưu trí, chia lợi nhuận và các quỹ tương tự',
    'f1120s.line.18': 'Chương trình phúc lợi cho nhân viên',
    'f1120s.line.19': 'Khoản khấu trừ cho tòa nhà thương mại tiết kiệm năng lượng (kèm Mẫu 7205)',
    'f1120s.line.20': 'Các khoản khấu trừ khác (kèm bảng kê)',
    'f1120s.line.21': 'Tổng các khoản khấu trừ: cộng dòng 7 đến dòng 20',
    'f1120s.line.22': 'Thu nhập (lỗ) kinh doanh thông thường: dòng 6 trừ dòng 21',
    'f1120s.line.23a': 'Thuế trên thu nhập thụ động ròng vượt mức hoặc thuế thu hồi LIFO (xem hướng dẫn)',
    'f1120s.line.23b': 'Thuế theo Schedule D (Mẫu 1120-S)',
    'f1120s.line.23c': 'Cộng dòng 23a và 23b (xem hướng dẫn về các khoản thuế khác)',
    'f1120s.line.24a': 'Thuế ước tính đã nộp trong năm và số nộp thừa năm trước chuyển sang năm nay',
    'f1120s.line.24b': 'Thuế đã nộp kèm Mẫu 7004',
    'f1120s.line.24c': 'Tín dụng thuế liên bang đã nộp trên nhiên liệu (kèm Mẫu 4136)',
    'f1120s.line.24d': 'Số tiền chọn nhận thanh toán theo Mẫu 3800',
    'f1120s.line.24z': 'Cộng dòng 24a đến 24d',
    'f1120s.line.25': 'Tiền phạt thuế ước tính',
    'f1120s.line.26': 'Số tiền còn nợ',
    'f1120s.line.27': 'Số nộp thừa',
    'f1120s.line.28': 'Số tiền ở dòng 27: chuyển sang thuế ước tính năm sau, hoặc hoàn lại',
    'scheduleC.year': 'Năm tính thuế',
    'scheduleC.print': 'In',
    'scheduleC.received1099Help': 'Các mẫu 1099‑NEC và 1099‑K bạn đã nhận trong năm, ghi đúng như trên mẫu. Được lưu theo năm, đối chiếu với dòng 1, và không bao giờ ghi sổ.',
    'scheduleC.badAmount': 'Nhập số tiền như trên mẫu, lớn hơn 0, ví dụ 5000.00.',
    'scheduleC.refused.notSoleProprietor': 'Schedule C dành cho cá nhân kinh doanh hoặc LLC một thành viên tại Hoa Kỳ. Loại hình tổ chức của công ty này khác; chủ sở hữu có thể đổi trong Cài đặt.',
    'scheduleC.refused.year': 'Pacioli chỉ có Schedule C cho năm 2026: các dòng và quy tắc lấy từ mẫu và hướng dẫn của IRS năm đó. Hãy chọn 2026.',
    'scheduleC.formYear': 'Schedule C (Mẫu 1040) {year}: Lãi hoặc lỗ từ hoạt động kinh doanh',
    'scheduleC.period': '{from} – {to}, bằng {currency}',
    'scheduleC.part.I': 'Phần I: Thu nhập',
    'scheduleC.part.II': 'Phần II: Chi phí',
    'scheduleC.part.III': 'Phần III: Giá vốn hàng bán',
    'scheduleC.col.line': 'Dòng',
    'scheduleC.col.label': 'Như in trên mẫu',
    'scheduleC.col.amount': 'Số tiền',
    'scheduleC.listed': 'Dành cho người khai thuế',
    'scheduleC.mealsLine': '{total} chi phí ăn uống, tính {percent}%: {deductible}',
    'scheduleC.note.13': 'Khấu hao trên sổ sách: là số liệu sổ sách. Khấu hao thuế và các lựa chọn của nó do người khai thuế quyết định.',
    'scheduleC.note.30': 'Không tính: phần sử dụng nhà ở cho kinh doanh do người khai thuế xác định (Mẫu 8829 hoặc phương pháp đơn giản).',
    'scheduleC.note.31': 'Dòng 29 trừ dòng 30; dòng 30 chưa được tính ở đây.',
    'scheduleC.note.35': 'Các tài khoản hàng tồn kho vào đầu năm.',
    'scheduleC.note.36-39': 'Tính ra: dòng 42 cộng dòng 41 trừ dòng 35. Sổ sách không tách mua hàng, nhân công, vật liệu và chi phí khác.',
    'scheduleC.note.41': 'Các tài khoản hàng tồn kho vào cuối năm.',
    'scheduleC.note.42': 'Các tài khoản giá vốn hàng bán trên dòng 4.',
    'scheduleC.by.company': 'do công ty này đặt',
    'scheduleC.by.group': 'theo nhóm {group}',
    'scheduleC.by.type': 'theo loại tài khoản',
    'scheduleC.by.standard': 'tài khoản của hệ thống tài khoản chuẩn',
    'scheduleC.by.name': 'theo tên',
    'scheduleC.tieTitle': 'Dòng 31 và báo cáo lãi lỗ',
    'scheduleC.tie': 'Lợi nhuận ròng của năm trên báo cáo lãi lỗ là {pl}; dòng 31 là {line31}.',
    'scheduleC.diff.meals': '{amount}: {percent}% chi phí ăn uống không được khấu trừ',
    'scheduleC.diff.outside': '{amount}: {account}, không bao giờ trên Schedule C',
    'scheduleC.diff.unmapped': '{amount}: {account}, không ở dòng nào',
    'scheduleC.diff.any': '{amount}: {account}',
    'scheduleC.ties': 'Mọi chênh lệch đều được giải thích.',
    'scheduleC.unplaced': 'Tài khoản chưa có dòng: {n}. Dòng 31 chưa tính các tài khoản này, nên chưa phải số cuối cùng cho đến khi từng tài khoản được xếp dòng.',
    'scheduleC.unplacedLower': 'Tài khoản chưa có dòng: {n}. Vì chưa tính các tài khoản này, dòng 31 thấp hơn {amount}, nên chưa phải số cuối cùng cho đến khi từng tài khoản được xếp dòng.',
    'scheduleC.unplacedHigher': 'Tài khoản chưa có dòng: {n}. Vì chưa tính các tài khoản này, dòng 31 cao hơn {amount}, nên chưa phải số cuối cùng cho đến khi từng tài khoản được xếp dòng.',
    'scheduleC.notFinal': 'Chưa phải số cuối cùng: tài khoản chưa có dòng: {n} (danh sách bên dưới)',
    'scheduleC.above': 'Dòng 31 cao hơn lợi nhuận ròng trong báo cáo lãi lỗ {amount}.',
    'scheduleC.below': 'Dòng 31 thấp hơn lợi nhuận ròng trong báo cáo lãi lỗ {amount}.',
    'scheduleC.overLine1': 'Các mẫu cộng lại nhiều hơn dòng 1 là {amount}. Hãy kiểm tra mọi khoản chúng báo cáo đã có trong sổ. Mẫu 1099‑K tính tổng gộp, nên hoàn tiền, phí và thuế bán hàng có thể giải thích một phần. Pacioli không thay đổi dòng 1.',
    'scheduleC.mealsBefore': 'chi phí ăn uống trước khi chia đôi: {amount}',
    'scheduleC.notTie': '{amount} chưa được giải thích. Hãy báo kế toán của bạn.',
    'scheduleC.unmappedTitle': 'Tài khoản không ở dòng nào',
    'scheduleC.unmappedWhy': 'Pacioli không đoán các tài khoản này. Hãy nhờ tác nhân của bạn xếp từng tài khoản vào một dòng (ví dụ: xếp Coworking Desk vào dòng 20b), hoặc để người khai thuế xếp.',
    'scheduleC.outsideTitle': 'Không bao giờ trên Schedule C',
    'scheduleC.preparerTitle': 'Dành cho người khai thuế',
    'scheduleC.preparer.home-office': 'Văn phòng tại nhà (dòng 30)',
    'scheduleC.preparer.vehicle': 'Phương pháp tính xe (dòng 9)',
    'scheduleC.preparer.depreciation': 'Khấu hao (dòng 13)',
    'scheduleC.preparer.self-employment-tax': 'Thuế tự doanh (Schedule SE)',
    'scheduleC.preparer.meals-80-percent': 'Chi phí ăn uống 80% hoặc 100%',
    'scheduleC.onLine': 'dòng {line}: {amount}',
    'scheduleC.drawsTitle': 'Chủ sở hữu rút vốn',
    'scheduleC.drawsWhy': 'Số chủ sở hữu rút ra là vốn chủ sở hữu, không bao giờ là chi phí trên Schedule C.',
    'scheduleC.received1099Title': 'Các mẫu 1099 đã nhận',
    // issue 172 (task us2): Schedule C's header answers.
    'scheduleC.hdr.title': 'Các câu hỏi trên Schedule C năm {year}',
    'scheduleC.hdr.f': 'F. Phương pháp kế toán',
    'scheduleC.hdr.cash': 'Tiền mặt (cash)',
    'scheduleC.hdr.accrual': 'Dồn tích (accrual)',
    'scheduleC.hdr.methodOther': 'Khác',
    'scheduleC.hdr.otherIs': 'Khác: {words}',
    'scheduleC.hdr.otherLabel': 'Phương pháp nào?',
    'scheduleC.hdr.otherNeeded': 'Hãy nêu phương pháp, tối đa 60 ký tự, ví dụ "hybrid".',
    'scheduleC.hdr.inv': 'Hàng tồn kho (mục 471(c))',
    'scheduleC.hdr.invInventory': 'Theo dõi là hàng tồn kho (Phần III)',
    'scheduleC.hdr.invSupplies': 'Coi là vật tư, nguyên liệu',
    'scheduleC.hdr.invBooks': 'Theo cách sổ sách tự ghi nhận hàng tồn kho',
    'scheduleC.hdr.i': 'I. Khoản chi phải lập mẫu 1099',
    'scheduleC.hdr.iYes': 'Có. Số nhà cung cấp được đánh dấu cần 1099 và được trả đủ mức phải lập: {n}.',
    'scheduleC.hdr.iNo': 'Không: trong các nhà cung cấp được đánh dấu cần 1099, không ai được trả đủ mức phải lập.',
    'scheduleC.hdr.iNoneMarked': 'Chưa có nhà cung cấp nào được đánh dấu cần 1099, nên sổ sách không cho thấy khoản nào. Nếu doanh nghiệp đã trả tiền cho nhà thầu, hãy đánh dấu họ ở trang Mẫu 1099, hoặc nhờ agent của bạn.',
    'scheduleC.hdr.iUnknown': 'Chưa biết: không đọc được tổng hợp 1099 năm {year}.',
    // task n99 (issue 172 follow-ups): the Forms 1099 page.
    'nav.form1099': 'Mẫu 1099',
    'nav.about.form1099': 'Số tiền trả cho từng nhà cung cấp được đánh dấu cần 1099 trong năm, so với ngưỡng của IRS.',
    'form1099.title': 'Mẫu 1099',
    'form1099.intro': 'Số tiền doanh nghiệp đã trả cho từng nhà cung cấp được đánh dấu cần 1099, theo ngày thanh toán.',
    'form1099.year': 'Các khoản trả trong năm',
    'form1099.preview': 'Bản xem trước: hãy đối chiếu từng tổng số và ngưỡng với hướng dẫn của IRS trước khi nộp. Pacioli không nộp cho IRS và không in mẫu. Khoản trả bằng thẻ cũng được tính ở đây: bên xử lý thẻ báo cáo các khoản đó trên mẫu 1099‑K, nên hãy trừ chúng khỏi tổng số của nhà cung cấp trước khi nộp.',
    'form1099.print': 'In',
    'form1099.need': 'Cần lập 1099 cho năm {year}',
    'form1099.needNone': 'Trong năm {year}, không nhà cung cấp nào được đánh dấu cần 1099 được trả đủ mức phải lập.',
    'form1099.below': 'Dưới ngưỡng',
    'form1099.col.party': 'Nhà cung cấp',
    'form1099.col.formBox': 'Mẫu và ô',
    'form1099.col.tin': 'TIN',
    'form1099.col.payments': 'Số lần trả',
    'form1099.col.refunds': 'Hoàn lại',
    'form1099.col.total': 'Đã trả năm {year}',
    'form1099.col.actions': 'Thao tác',
    'form1099.formBox': '1099‑{form} ô {box}, {label}',
    'form1099.tinEnding': 'Kết thúc bằng {last4}',
    'form1099.tinMissing': 'Chưa có TIN: mẫu cần có TIN.',
    'form1099.negative': 'Số hoàn lại trong năm {year} lớn hơn số đã trả.',
    'form1099.thresholds': 'Ngưỡng áp dụng',
    'form1099.thresholdLine': '{formBox}: từ {amount} trở lên',
    'form1099.source': 'Theo hướng dẫn của IRS cho mẫu 1099‑MISC và 1099‑NEC, bản 12/2026.',
    'form1099.unmarked': 'Được trả trong năm {year}, chưa đánh dấu',
    'form1099.unmarkedHelp': 'Các nhà cung cấp này được trả tiền trong năm {year} nhưng chưa được đánh dấu cần 1099. Nhà thầu, bên cho thuê hoặc luật sư thường cần; phần lớn nhà cung cấp là công ty thì không.',
    'form1099.empty': 'Chưa có nhà cung cấp nào được đánh dấu cần 1099, và không nhà cung cấp nào được trả tiền trong năm {year}.',
    'form1099.noTable': 'Pacioli chỉ có ngưỡng của IRS cho năm 2026, nên không xác định được ai cần 1099 cho năm {year}. Agent của bạn có thể đọc tổng số năm {year} theo ngưỡng bạn đưa.',
    'form1099.notUs': 'Mẫu 1099 dành cho công ty Hoa Kỳ; công ty này không ở Hoa Kỳ.',
    'form1099.notUsd': 'Đồng tiền của công ty là {currency}: ngưỡng của IRS tính bằng đô la Mỹ, còn các tổng số này tính bằng {currency}.',
    'form1099.printLine': 'Mẫu 1099 năm {year}, {company}. Bản xem trước, chưa nộp.',
    'form1099.paid': 'Đã trả {amount}',
    'form1099.mark': 'Đánh dấu',
    'form1099.change': 'Sửa',
    'form1099.markOther': 'Đánh dấu một nhà cung cấp',
    'form1099.changeFor': 'Sửa: {party}',
    'form1099.markFor': 'Đánh dấu: {party}',
    'form1099.ownerOnly': 'Chỉ chủ sở hữu mới đánh dấu nhà cung cấp cần 1099.',
    'form1099.reason': 'Đánh dấu trên trang Mẫu 1099: {party}',
    'form1099.f.title': 'Đánh dấu {party}',
    'form1099.f.party': 'Nhà cung cấp',
    'form1099.f.needs': 'Cần 1099',
    'form1099.f.yes': 'Có',
    'form1099.f.no': 'Không',
    'form1099.f.form': 'Mẫu',
    'form1099.f.box': 'Ô',
    'form1099.f.boxOption': '{box}, {label}',
    'form1099.f.tin': 'TIN (SSN, EIN hoặc ITIN)',
    'form1099.f.tinShow': 'Hiện',
    'form1099.f.tinHide': 'Ẩn',
    'form1099.f.tinShowLabel': 'Hiện TIN',
    'form1099.f.tinHideLabel': 'Ẩn TIN',
    'form1099.f.tinOnFile': 'Đã có: kết thúc bằng {last4}.',
    'form1099.f.tinNone': 'Chưa có.',
    'form1099.f.tinKeep': 'Để trống để giữ TIN đã có.',
    'form1099.f.tinRemove': 'Xoá TIN đã có',
    'form1099.f.save': 'Lưu',
    'form1099.f.cancel': 'Huỷ',
    'form1099.f.nothing': 'Không có gì thay đổi.',
    'form1099.saved.marked': 'Đã lưu: {party} được đánh dấu cho {formBox}.',
    'form1099.saved.unmarked': 'Đã lưu: {party} không còn cần 1099. Mẫu, ô và TIN vẫn được giữ.',
    'form1099.r.party': 'Hãy gõ tên nhà cung cấp.',
    'form1099.r.notSupplier': '{party} không phải nhà cung cấp. Chỉ nhà cung cấp mới được đánh dấu cần 1099.',
    'form1099.r.noParty': 'Không có nhà cung cấp tên {party}. Hãy chọn trong danh sách.',
    'form1099.r.tin': 'TIN gồm 9 chữ số: SSN, EIN hoặc ITIN. Có thể gõ kèm gạch ngang và dấu cách. Hãy gõ lại.',
    'form1099.r.form': 'Hãy chọn mẫu.',
    'form1099.r.box': 'Hãy chọn ô.',
    'form1099.r.notSaved': 'Không lưu được, và chưa có gì thay đổi. Hãy thử lại; nếu vẫn lỗi, hãy nhờ agent xem nhật ký của máy chủ.',
    'scheduleC.hdr.iLink': 'Xem các khoản trả 1099 năm {year}',
    'scheduleC.hdr.iNoneMarkedApprover': 'Chưa có nhà cung cấp nào được đánh dấu cần 1099, nên sổ sách không cho thấy khoản nào. Nếu doanh nghiệp đã trả tiền cho nhà thầu, hãy nhờ chủ sở hữu đánh dấu họ ở trang Mẫu 1099, hoặc nhờ agent của bạn.',
    'scheduleC.hdr.iNoneMarkedViewer': 'Chưa có nhà cung cấp nào được đánh dấu cần 1099, nên sổ sách không cho thấy khoản nào. Nếu doanh nghiệp đã trả tiền cho nhà thầu, chủ sở hữu hoặc agent sẽ đánh dấu các nhà cung cấp cần 1099.',
    'scheduleC.hdr.j': 'J. Đã nộp, hoặc sẽ nộp, mẫu 1099',
    'scheduleC.hdr.yes': 'Có',
    'scheduleC.hdr.no': 'Không',
    'scheduleC.hdr.jNotAsked': 'Chỉ hỏi khi dòng I là Có.',
    'scheduleC.hdr.notSet': 'Chưa nêu',
    'scheduleC.hdr.notSetLine': 'Chưa nêu. Pacioli không tự giả định câu trả lời.',
    'scheduleC.hdr.statedFor': 'Nêu cho năm {year}; áp dụng cho các năm sau đến khi bạn đổi.',
    'scheduleC.hdr.savedOn': 'Lưu ngày {date}.',
    'scheduleC.hdr.ownerOnly': 'Chỉ chủ doanh nghiệp nêu các mục này.',
    'scheduleC.hdr.set': 'Nêu',
    'scheduleC.hdr.change': 'Đổi',
    'scheduleC.hdr.save': 'Lưu',
    'scheduleC.hdr.cancel': 'Hủy',
    'scheduleC.hdr.saved': 'Đã lưu. Ghi nhận là {id}.',
    'scheduleC.hdr.unchanged': 'Không có gì thay đổi.',
    'scheduleC.hdr.reason': 'Các câu trả lời trên Schedule C năm {year}, trên trang Schedule C',
    'scheduleC.received1099Total': '1099‑NEC {nec}, 1099‑K {k}: cộng {total}, so với doanh thu gộp (dòng 1) {line1}.',
    'scheduleC.received1099Why': 'Từ các mẫu đã lưu cho năm, như trên giấy. Hoàn tiền và phí được hiển thị riêng, không bị trừ; Pacioli không thay đổi dòng 1.',
    'scheduleC.rcv.empty': 'Chưa lưu mẫu nào cho năm {year}.',
    'scheduleC.rcv.add': 'Thêm mẫu',
    'scheduleC.rcv.formCol': 'Mẫu',
    'scheduleC.rcv.payerCol': 'Bên trả',
    'scheduleC.rcv.amountCol': 'Số tiền',
    'scheduleC.rcv.noteCol': 'Ghi chú',
    'scheduleC.rcv.actions': 'Đổi hoặc xóa',
    'scheduleC.rcv.payer': 'Bên trả, như trên mẫu',
    'scheduleC.rcv.amount': 'Số tiền, như trên mẫu',
    'scheduleC.rcv.note': 'Ghi chú (không bắt buộc)',
    'scheduleC.rcv.byAgent': 'Do trợ lý AI ghi',
    'scheduleC.rcv.change': 'Đổi',
    'scheduleC.rcv.remove': 'Xóa',
    'scheduleC.rcv.save': 'Lưu',
    'scheduleC.rcv.cancel': 'Hủy',
    'scheduleC.rcv.changeName': 'Đổi mẫu {form} của {payer}',
    'scheduleC.rcv.removeName': 'Xóa mẫu {form} của {payer}',
    'scheduleC.rcv.removeTitle': 'Xóa mẫu {form} của {payer}?',
    'scheduleC.rcv.removeWhat': 'Sổ sách không thay đổi gì. Việc xóa được ghi nhận, và lịch sử của mẫu vẫn được giữ.',
    'scheduleC.rcv.ownerOnly': 'Chỉ chủ sở hữu thay đổi các mục này.',
    'scheduleC.rcv.saved': 'Đã lưu. Ghi nhận là {id}.',
    'scheduleC.rcv.unchanged': 'Không có gì thay đổi.',
    'scheduleC.rcv.needPayer': 'Nhập bên đã gửi mẫu.',
    'scheduleC.rcv.payerLong': 'Tên bên trả tối đa 200 ký tự.',
    'scheduleC.rcv.noteLong': 'Ghi chú tối đa 300 ký tự.',
    'scheduleC.rcv.tooMany': 'Pacioli lưu tối đa 50 mẫu mỗi năm. Hãy xóa một mẫu trước khi thêm mẫu khác.',
    'scheduleC.rcv.gone': 'Mẫu đó không còn được lưu; danh sách đã được tải lại.',
    'scheduleC.rcv.reason': 'Các mẫu 1099 đã nhận năm {year}, từ trang Schedule C',
    'scheduleC.rcv.over': 'Các mẫu cộng lại nhiều hơn dòng 1 là {amount}. Phần đối chiếu ở bản tóm tắt bên dưới.',
    'scheduleC.rcv.toStatement': 'Đến bản giải trình cần đính kèm',
    'scheduleC.rcv.fig.nec': 'Các mẫu 1099‑NEC',
    'scheduleC.rcv.fig.k': 'Các mẫu 1099‑K',
    'scheduleC.rcv.fig.together': 'Cộng',
    'scheduleC.rcv.fig.line1': 'Doanh thu gộp (dòng 1)',
    'scheduleC.rcv.fig.difference': 'Chênh lệch',
    'scheduleC.rcv.fig.refunds': 'Hoàn tiền (dòng 2), hiển thị riêng',
    'scheduleC.rcv.fig.fees': 'Phí (dòng 10), hiển thị riêng',
    'scheduleC.rcv.kNote': 'Hướng dẫn Schedule C chỉ yêu cầu giải trình cho mẫu 1099‑NEC. Với 1099‑K, hướng dẫn chỉ tới phần Instructions for Payee trên mẫu và IRS.gov/Gig. Đối chiếu 1099‑K thế nào là việc của người lập tờ khai.',
    'scheduleC.rcv.statementTitle': 'Bản giải trình cần đính kèm (1099‑NEC cao hơn dòng 1)',
    'scheduleC.rcv.statementWhy': 'Hướng dẫn Schedule C (2026), dòng 1, ghi:',
    'scheduleC.rcv.statementDraft': 'Bản nháp có sẵn số liệu. Phần giải thích do bạn hoặc người lập tờ khai viết.',
    'scheduleC.rcv.copy': 'Sao chép bản nháp',
    'scheduleC.rcv.copied': 'Đã sao chép.',
    'scheduleC.rcv.copyFailed': 'Trình duyệt không cho sao chép. Bản nháp đã được chọn: hãy sao chép bằng bàn phím.',
    'scheduleC.se.title': 'Thuế tự doanh đến nay (Schedule SE)',
    'scheduleC.se.titlePast': 'Thuế tự doanh năm {year} (Schedule SE)',
    'scheduleC.se.link': 'Thuế tự doanh đến nay và các hạn nộp 1040-ES',
    'scheduleC.se.linkPast': 'Thuế tự doanh năm {year} và các hạn nộp 1040-ES',
    'scheduleC.se.period': 'Bản xem trước: cần một người khai thuế Hoa Kỳ xem lại. Không phải hồ sơ khai thuế. Tính trên lợi nhuận của cơ sở này, từ {from} đến {to}.',
    'scheduleC.se.notFinal': 'Chưa phải số cuối cùng: tài khoản chưa có dòng trên Schedule C: {n}. Xếp dòng cho các tài khoản này có thể làm thay đổi các số ở đây và việc có thuế hay không.',
    'scheduleC.se.toList': 'Xem danh sách',
    'scheduleC.se.noProfit': 'Đến nay chưa có lợi nhuận nên không có thuế tự doanh từ cơ sở này.',
    'scheduleC.se.noProfitPast': 'Năm {year} không có lợi nhuận nên không có thuế tự doanh từ cơ sở này.',
    'scheduleC.se.noProfitUnplaced': 'Khi chưa tính các tài khoản đó, cơ sở này không có lợi nhuận.',
    'scheduleC.se.under': 'Thu nhập ròng là {amount}, dưới {floor}: đến nay không có thuế tự doanh từ cơ sở này.',
    'scheduleC.se.underPast': 'Thu nhập ròng là {amount}, dưới {floor}: không có thuế tự doanh từ cơ sở này.',
    'scheduleC.se.underUnplaced': 'Khi chưa tính các tài khoản đó, thu nhập ròng là {amount}, dưới {floor}.',
    'scheduleC.se.fig.line31': 'Lợi nhuận ròng đến nay (Schedule C dòng 31)',
    'scheduleC.se.fig.line31Past': 'Lợi nhuận ròng (Schedule C dòng 31)',
    'scheduleC.se.fig.net': 'Thu nhập ròng ({rate} của số trên)',
    'scheduleC.se.fig.socialSecurity': 'An sinh xã hội ({rate}, tính trên tối đa {limit})',
    'scheduleC.se.fig.medicare': 'Medicare ({rate})',
    'scheduleC.se.fig.tax': 'Thuế tự doanh trên lợi nhuận này',
    'scheduleC.se.fig.half': 'Một nửa, được trừ trên tờ khai của bạn',
    'scheduleC.se.datesTitle': 'Các hạn nộp theo Form 1040-ES cho năm {year}',
    'scheduleC.se.col.payment': 'Kỳ nộp',
    'scheduleC.se.col.due': 'Hạn nộp',
    'scheduleC.se.col.state': 'Tình trạng',
    'scheduleC.se.payment.1': 'Kỳ 1',
    'scheduleC.se.payment.2': 'Kỳ 2',
    'scheduleC.se.payment.3': 'Kỳ 3',
    'scheduleC.se.payment.4': 'Kỳ 4',
    'scheduleC.se.state.passed': 'Đã qua',
    'scheduleC.se.state.next': 'Kế tiếp',
    'scheduleC.se.state.later': 'Sau đó',
    'scheduleC.se.datesNote': 'Chỉ là ngày hạn. Có phải nộp hay không và nộp bao nhiêu được tính trên tờ khai cá nhân của bạn.',
    'scheduleC.se.leavesOut': 'Những gì chưa tính: {items} và {n} mục khác',
    'scheduleC.se.outName.wages': 'tiền lương đi làm',
    'scheduleC.se.outName.other-businesses': 'các cơ sở kinh doanh khác',
    'scheduleC.se.outName.spouse': 'cơ sở của vợ hoặc chồng',
    'scheduleC.se.outName.additional-medicare': 'thuế Medicare bổ sung',
    'scheduleC.se.outName.church': 'thu nhập từ nhà thờ',
    'scheduleC.se.outName.optional-methods': 'các phương pháp tùy chọn',
    'scheduleC.se.outName.line-31': 'điều chỉnh dòng 31 của người khai thuế',
    'scheduleC.se.outName.not-subject': 'thu nhập không chịu thuế này',
    'scheduleC.se.out.wages': 'Tiền lương đi làm. Tiền lương dùng trước một phần mức tối đa an sinh xã hội của năm, nên phần an sinh xã hội có thể thấp hơn.',
    'scheduleC.se.out.other-businesses': 'Các cơ sở kinh doanh, nông trại và công ty hợp danh khác của bạn. Một Schedule SE cộng chung tất cả, nên khoản lỗ của cơ sở này làm giảm số của cơ sở khác, và mức 400 USD được xét trên tổng số.',
    'scheduleC.se.out.spouse': 'Cơ sở của vợ hoặc chồng. Mỗi người có Schedule SE riêng, và cơ sở hai người cùng điều hành có thể được chia.',
    'scheduleC.se.out.additional-medicare': 'Thuế Medicare bổ sung 0,9%. Có thể áp dụng khi tiền lương và thu nhập tự doanh cộng lại trên 250.000 USD (vợ chồng khai chung), 125.000 USD (vợ chồng khai riêng) hoặc 200.000 USD (các trường hợp khác).',
    'scheduleC.se.out.church': 'Thu nhập của nhân viên nhà thờ, và quy định cho mục sư, linh mục và tu sĩ.',
    'scheduleC.se.out.optional-methods': 'Các phương pháp tùy chọn cho nông trại và ngoài nông trại.',
    'scheduleC.se.out.line-31': 'Những gì người khai thuế còn điều chỉnh ở dòng 31: chưa trừ chi phí văn phòng tại nhà, và khấu hao là số trên sổ sách, không phải số tính thuế.',
    'scheduleC.se.out.not-subject': 'Thu nhập trên Schedule C không chịu thuế này: của nhân viên theo luật định (statutory employee) và phí công chứng.',
    'scheduleC.se.source': 'Theo Schedule SE {year} và hướng dẫn, thông báo cho năm {year} của Cơ quan An sinh Xã hội Hoa Kỳ và Form 1040-ES ({year}), kiểm tra ngày {checked}.',
    'scheduleC.source': 'Theo mẫu và hướng dẫn của IRS, kiểm tra ngày {checked}:',
    'scheduleC.line.1': 'Doanh thu gộp hoặc doanh số',
    'scheduleC.line.2': 'Hàng bán bị trả lại và giảm giá',
    'scheduleC.line.3': 'Dòng 1 trừ dòng 2',
    'scheduleC.line.4': 'Giá vốn hàng bán (từ dòng 42)',
    'scheduleC.line.5': 'Lợi nhuận gộp',
    'scheduleC.line.6': 'Thu nhập khác',
    'scheduleC.line.7': 'Tổng thu nhập',
    'scheduleC.line.8': 'Quảng cáo',
    'scheduleC.line.9': 'Chi phí xe ô tô và xe tải',
    'scheduleC.line.10': 'Hoa hồng và phí',
    'scheduleC.line.11': 'Lao động thuê khoán',
    'scheduleC.line.12': 'Hao kiệt tài nguyên',
    'scheduleC.line.13': 'Khấu hao và khoản khấu trừ theo mục 179',
    'scheduleC.line.14': 'Chương trình phúc lợi cho nhân viên (trừ dòng 19)',
    'scheduleC.line.15': 'Bảo hiểm (trừ bảo hiểm y tế)',
    'scheduleC.line.16a': 'Lãi vay: thế chấp (trả cho ngân hàng…)',
    'scheduleC.line.16b': 'Lãi vay: vay mua xe',
    'scheduleC.line.16c': 'Lãi vay: khác',
    'scheduleC.line.17': 'Dịch vụ pháp lý và chuyên môn',
    'scheduleC.line.18': 'Chi phí văn phòng',
    'scheduleC.line.19': 'Chương trình hưu trí và chia lợi nhuận',
    'scheduleC.line.20a': 'Thuê: xe, máy móc và thiết bị',
    'scheduleC.line.20b': 'Thuê: tài sản kinh doanh khác',
    'scheduleC.line.21': 'Sửa chữa và bảo trì',
    'scheduleC.line.22': 'Vật tư (không tính trong Phần III)',
    'scheduleC.line.23': 'Thuế và giấy phép',
    'scheduleC.line.24a': 'Công tác phí',
    'scheduleC.line.24b': 'Chi phí ăn uống được khấu trừ',
    'scheduleC.line.25': 'Điện, nước và tiện ích',
    'scheduleC.line.26': 'Tiền lương (trừ các khoản tín dụng việc làm)',
    'scheduleC.line.27a': 'Khấu trừ tòa nhà thương mại tiết kiệm năng lượng (Mẫu 7205)',
    'scheduleC.line.27b': 'Chi phí khác (từ dòng 48)',
    'scheduleC.line.28': 'Tổng chi phí trước chi phí sử dụng nhà ở cho kinh doanh',
    'scheduleC.line.29': 'Lãi (lỗ) tạm tính',
    'scheduleC.line.30': 'Chi phí sử dụng nhà ở cho kinh doanh',
    'scheduleC.line.31': 'Lãi (lỗ) ròng',
    'scheduleC.line.35': 'Hàng tồn kho đầu năm',
    'scheduleC.line.36-39': 'Mua hàng, nhân công, vật liệu và chi phí khác (dòng 36 đến 39, gộp lại)',
    'scheduleC.line.40': 'Cộng dòng 35 đến 39',
    'scheduleC.line.41': 'Hàng tồn kho cuối năm',
    'scheduleC.line.42': 'Giá vốn hàng bán',
    'orgType.tt133': 'Doanh nghiệp nhỏ và vừa (Thông tư 133/2016)',
    'orgType.tt99': 'Doanh nghiệp theo Thông tư 99/2025',
    'orgType.brings.tt99': 'Thông tư 99/2025 có hệ thống tài khoản và các báo cáo riêng: B01-DN, B02-DN và B03-DN. Chuyển từ Thông tư 200/2014? Hãy nhờ agent của bạn lập bút toán số dư đầu kỳ từ bảng cân đối tài khoản TT200 cuối cùng: agent lập bản nháp để bạn xem và duyệt, và chưa có gì được ghi sổ cho đến khi bạn duyệt.',
    'orgType.brings.household': 'Thông tư 152/2025: các sổ theo tình trạng thuế (S1a-HKD, S2a-HKD, hoặc S2b-HKD đến S2e-HKD; S3a-HKD cho thuế khác) trên trang Sổ kế toán, sổ doanh thu và theo dõi ngưỡng 1 tỷ đồng trên trang Sổ thu chi và thuế hộ kinh doanh. Bạn chọn tình trạng thuế ở đó sau khi tạo.',
    'orgType.bringsMade.household': 'Thông tư 152/2025: các sổ theo tình trạng thuế (S1a-HKD, S2a-HKD, hoặc S2b-HKD đến S2e-HKD; S3a-HKD cho thuế khác) trên trang Sổ kế toán, sổ doanh thu và theo dõi ngưỡng 1 tỷ đồng trên trang Sổ thu chi và thuế hộ kinh doanh, nơi bạn chọn tình trạng thuế.',
    'orgType.brings.nonprofit': 'Nonprofit: cho tổ chức 501(c)(3). Tài sản thuần thay cho vốn chủ sở hữu, cùng Báo cáo hoạt động và Báo cáo tình hình tài chính. Bảng lương không tính FUTA, vì tổ chức 501(c)(3) không phải nộp; tổ chức 501(c) loại khác phải nộp FUTA và chưa được hỗ trợ.',
    'orgType.brings.micro': 'Thông tư 58/2026: sổ kế toán, và với nhóm 2 và nhóm 4 là báo cáo B01-DNSN và B02-DNSN, theo nhóm thuế của doanh nghiệp (phương pháp tính thuế GTGT và thuế TNDN). Năm tài chính bắt đầu trước ngày 01/7/2026 theo Thông tư 132/2018.',
    'setup.typeBrings': 'Gồm',
    'orgType.micro': 'Doanh nghiệp siêu nhỏ (Thông tư 58/2026)',
    'orgType.household': 'Hộ kinh doanh (Thông tư 152/2025)',
    'orgType.cooperative': 'Hợp tác xã (bản xem trước)',
    'orgType.sole-proprietor': 'Cá nhân kinh doanh hoặc công ty TNHH một thành viên (single-member LLC)',
    'orgType.partnership': 'Công ty hợp danh hoặc công ty TNHH nhiều thành viên (multi-member LLC)',
    'orgType.s-corp': 'Công ty S (S corporation)',
    'orgType.c-corp': 'Công ty C (C corporation)',
    'orgType.nonprofit': 'Tổ chức phi lợi nhuận',
    'orgType.private-foundation': 'Quỹ tư nhân (nộp Mẫu 990-PF)',
    'orgType.brings.private-foundation': 'Tổ chức 501(c)(3) cấp tài trợ từ các khoản đầu tư của chính mình, như quỹ của một gia đình hay một công ty. Giữ hệ thống tài khoản phi lợi nhuận, và thêm tài khoản cho các khoản đầu tư, tài trợ phải trả và thuế trên thu nhập đầu tư ròng (excise tax).',
    'orgType.foundationNotCovered': 'Chưa hỗ trợ: quỹ tư nhân tự hoạt động (private operating foundation), quỹ hoạt động được miễn (exempt operating foundation), và quỹ tín thác từ thiện được coi như quỹ tư nhân. Với các trường hợp đó, hãy làm việc với người lập tờ khai thuế Mỹ của bạn.',
    'orgType.inSentence.private-foundation': 'quỹ tư nhân',
    'orgType.inSentence.nonprofit': 'tổ chức phi lợi nhuận',
    'setup.orgType': 'Loại hình tổ chức',
    'setup.chartLater': 'Sau này, chỉ chọn được loại hình có hệ thống tài khoản khác khi chưa có gì dùng các tài khoản của hệ thống này: khi đã ghi sổ một bút toán, hệ thống tài khoản được giữ nguyên.',
    'setup.microEligibilityBasis': 'Nghị định 80/2021 Điều 5 khoản 1, theo bản đã công bố, ghi là còn hiệu lực. Chúng tôi không thấy văn bản sửa đổi nào sau đó, nhưng chỉ nguồn thứ cấp nói vậy: câu hỏi dành cho kế toán của bạn.',
    'setup.microEligibility': 'Doanh nghiệp siêu nhỏ (Nghị định 80/2021 Điều 5 khoản 1), chỉ để tham khảo, không phải điều kiện: số lao động tham gia bảo hiểm xã hội bình quân năm không quá 10 người, và tổng doanh thu của năm hoặc tổng nguồn vốn không quá mức của lĩnh vực. Nông nghiệp, lâm nghiệp, thủy sản; công nghiệp và xây dựng: doanh thu không quá 3 tỷ đồng hoặc nguồn vốn không quá 3 tỷ đồng. Thương mại và dịch vụ: doanh thu không quá 10 tỷ đồng hoặc nguồn vốn không quá 3 tỷ đồng. Doanh nghiệp tự xác định quy mô (Điều 10): Pacioli không kiểm tra.',
    'setup.orgTypeNotYet': '{type}: chưa hỗ trợ',
    'setup.chartOfType': 'Hệ thống tài khoản: {chart}. Loại hình quyết định hệ thống này.',
    'setup.orgTypesLater': 'Chưa hỗ trợ, mỗi loại hình được theo dõi trong một yêu cầu của Pacioli: {list}.',
    'setup.issueRef': 'yêu cầu số {issue}',
    'setup.countryHelpTypes': 'Quốc gia đề xuất tiền tệ, năm tài chính và định dạng ngày bên dưới, cùng các loại hình tổ chức: loại hình quyết định hệ thống tài khoản. Có thể đổi tiền tệ và năm tài chính.',
    'settings.orgType.chartStays': 'Hệ thống tài khoản giữ nguyên: {chart}.',
    'settings.orgType.chartChanges': 'Hệ thống tài khoản đổi thành {chart}: mọi tài khoản được thay bằng tài khoản của hệ thống này, kèm các tài khoản mặc định. Pacioli từ chối nếu đã ghi sổ hoặc có bản ghi dùng tài khoản.',
    'settings.orgType.chartBecomes': 'Hệ thống tài khoản sẽ là {chart}. Nếu công ty đang dùng hệ thống khác, mọi tài khoản được thay bằng tài khoản của hệ thống này, kèm các tài khoản mặc định; Pacioli từ chối nếu đã ghi sổ hoặc có bản ghi dùng tài khoản.',
    'settings.orgType.changedChart': 'Loại hình tổ chức: {type}; hệ thống tài khoản: {chart}. Đã ghi nhận là {id}.',
    'setup.issue.typeNoPack': 'Loại hình này chưa có trong Pacioli. Hãy chọn loại hình đã có.',
    'setup.issue.typeRequired': 'Hãy chọn loại hình tổ chức.',
    'settings.orgType.title': 'Loại hình tổ chức',
    'settings.orgType.what': 'Loại hình quyết định hệ thống tài khoản. Khi đổi, hệ thống tài khoản được thay bằng của loại hình mới, chỉ khi chưa ghi sổ gì và chưa có bản ghi nào dùng tài khoản.',
    'settings.orgType.whatKeeps':
      'Loại hình này giữ hệ thống tài khoản {chart} bên dưới: không tài khoản nào bị thay, các bút toán đã ghi sổ giữ nguyên.',
    'settings.orgType.whatToday':
      'Thay đổi có hiệu lực từ hôm nay.',
    'settings.orgType.householdToday': 'Thay đổi này có hiệu lực từ hôm nay: sổ sách và biểu mẫu theo Thông tư 133 không còn áp dụng cho công ty này, thay vào đó công ty ghi sổ hộ kinh doanh theo Thông tư 152.',
    'settings.orgType.none': 'chưa đặt',
    'settings.orgType.new': 'Loại hình',
    'settings.orgType.change': 'Đổi loại hình',
    'settings.orgType.confirm': 'Đổi loại hình tổ chức thành {type}?',
    'settings.orgType.confirmWhat': 'Nếu hệ thống tài khoản của loại hình khác với của công ty, mọi tài khoản được thay bằng hệ thống của loại hình, kèm các tài khoản mặc định. Pacioli từ chối nếu đã ghi sổ hoặc có bản ghi dùng tài khoản.',
    'settings.orgType.changed': 'Loại hình tổ chức: {type}. Đã ghi nhận là {id}.',
    'settings.orgType.log': 'Loại hình tổ chức: {from} → {to}',
    'settings.orgType.logChart': '(hệ thống tài khoản: {from} → {to})',
    'settings.orgType.ownChart': 'hệ thống tài khoản riêng của công ty',
    'settings.orgType.refused.POSTED_ENTRIES': 'Không đổi được loại hình: hệ thống tài khoản sẽ thay đổi ({from} → {to}), mà công ty đã có bút toán ghi sổ, vẫn nằm trên các tài khoản đã ghi. Không có gì thay đổi.',
    'settings.orgType.refused.ACCOUNTS_IN_USE': 'Không đổi được loại hình: hệ thống tài khoản sẽ thay đổi ({from} → {to}), mà các tài khoản đang được dùng ({inUse}). Pacioli chỉ thay hệ thống tài khoản khi chưa có gì dùng đến. Không có gì thay đổi.',
    'settings.orgType.refused.PACK_NOT_YET': '{type} chưa có trong Pacioli: sẽ có cùng issue {issue}. Không có gì thay đổi.',
    'settings.orgType.refused.UNKNOWN_TYPE': 'Quốc gia của công ty không có loại hình này. Không có gì thay đổi.',
    'settings.orgType.held': 'Từ {date}: {type}',
    'settings.orgType.heldWhy': 'Việc chuyển vào hoặc ra khỏi chế độ doanh nghiệp siêu nhỏ chờ đến đầu năm tài chính (Thông tư 58/2026 Điều 4 khoản 3–4): năm nay đã có bút toán ghi sổ. Đến lúc đó loại hình giữ nguyên như hiện tại.',
    'settings.orgType.heldSet': 'Đã đặt chuyển sang {type} từ {date}, đầu năm tài chính: năm nay đã có bút toán ghi sổ. Đến lúc đó loại hình vẫn là {now}. Đã ghi nhận: {id}.',
    'settings.orgType.heldAlready': 'Không có gì thay đổi: loại hình đã được đặt chuyển sang {type} từ {date}. Đến lúc đó vẫn là {now}.',
    'settings.orgType.takenBack': 'Đã hủy thay đổi chờ đến {date}: loại hình vẫn là {now}. Đã ghi nhận: {id}.',
    'settings.orgType.takeBackHelp': 'Chọn loại hình hiện tại sẽ hủy thay đổi sang {type} từ {date}.',
    'settings.orgType.confirmTakeBack': 'Hủy thay đổi sang {type} từ {date}?',
    'settings.orgType.takeBackSend': 'Đồng ý, hủy thay đổi',
    'settings.orgType.confirmWaitsNow': 'Việc chuyển vào hoặc ra khỏi chế độ doanh nghiệp siêu nhỏ có hiệu lực từ đầu năm tài chính. Năm tài chính này chưa ghi sổ nghiệp vụ nào nên thay đổi có hiệu lực từ đầu năm, ngày {date} (Thông tư 58/2026 Điều 4 khoản 3, 4).',
    'settings.orgType.confirmWaitsNext': 'Việc chuyển vào hoặc ra khỏi chế độ doanh nghiệp siêu nhỏ có hiệu lực từ đầu năm tài chính. Năm tài chính này đã ghi sổ nên thay đổi có hiệu lực từ ngày {date}, đầu năm tài chính tiếp theo; đến lúc đó loại hình giữ nguyên (Thông tư 58/2026 Điều 4 khoản 3, 4).',
    'settings.orgType.logFrom': 'Loại hình tổ chức: {from} → {to}, từ ngày {date}',
    'settings.orgType.logTakenBack': 'Đã hủy: thay đổi sang {type} từ ngày {date}; loại hình giữ nguyên là {stays}',
    'settings.microGroup.log': 'Nhóm thuế: {from} → {to}, từ ngày {date}',
    'settings.microGroup.logGroup': '{group} ({words})',
    'books.micro.span': 'Từ {from} đến {to}: nhóm {group} ({words}); doanh nghiệp mở {books}.',
    'books.micro.spanNoGroup': 'Từ {from} đến {to}: chưa chọn nhóm thuế nên chưa mở sổ nào theo Thông tư 58.',
    'books.micro.setGroup': 'Chọn nhóm thuế',
    'home.microSize.title': 'Doanh nghiệp có thể đã vượt quy mô siêu nhỏ',
    'home.microSize.capital': 'Theo sổ sách, nguồn vốn vượt mức quy định và chưa có doanh thu đủ một năm để xét. Nếu không còn là siêu nhỏ, chế độ kế toán thay đổi từ ngày {from}.',
    'home.microSize.any': 'Theo sổ sách, doanh thu và nguồn vốn vượt mức quy định. Nếu không còn là siêu nhỏ, chế độ kế toán thay đổi từ ngày {from}.',
    'home.microSize.action': 'Xem số liệu',
    'home.unchecked.microSize': 'quy mô doanh nghiệp siêu nhỏ',
    'microSize.title': 'Doanh nghiệp có thể đã vượt quy mô siêu nhỏ',
    'microSize.titleSome': 'Hãy đối chiếu quy mô với ngành kinh doanh chính',
    'microSize.limit.tradeServices': 'Thương mại và dịch vụ: doanh thu không quá {revenue} hoặc nguồn vốn không quá {capital}.',
    'microSize.limit.agricultureIndustryConstruction': 'Nông nghiệp, lâm nghiệp, thủy sản, công nghiệp và xây dựng: doanh thu không quá {revenue} hoặc nguồn vốn không quá {capital}.',
    'microSize.over': 'Đã vượt.',
    'microSize.within': 'Chưa vượt.',
    'microSize.next': 'Nếu không còn là siêu nhỏ, chế độ kế toán thay đổi từ ngày {from}.',
    'microSize.nextSome': 'Nếu số liệu chưa vượt mức của ngành kinh doanh chính thì không cần làm gì ở đây. Nếu đã vượt và doanh nghiệp không còn là siêu nhỏ, chế độ kế toán thay đổi từ ngày {from}.',
    'microSize.more': 'Xem thêm về việc này',
    'microSize.keeps': 'Đến hết năm tài chính, ngày {until}, doanh nghiệp vẫn giữ sổ theo Thông tư 58. Từ ngày {from}, doanh nghiệp không còn là siêu nhỏ áp dụng Thông tư 133 hoặc Thông tư 99 (Thông tư 58/2026, Điều 4 khoản 2). Hãy hỏi kế toán trước khi thay đổi.',
    'microSize.last': 'Năm tài chính trước, từ {from} đến {to}: doanh thu {revenue}, nguồn vốn {capital}.',
    'microSize.lastCapital': 'Nguồn vốn ngày {date}: {capital}. Pacioli không có doanh thu đủ một năm nên chỉ xét nguồn vốn.',
    'microSize.soFar': 'Năm tài chính này đến nay, từ {from} đến {to}: doanh thu {revenue}, nguồn vốn {capital}. Số liệu còn có thể thay đổi.',
    'microSize.unknown': 'Pacioli không biết ngành kinh doanh chính và số lao động tham gia bảo hiểm xã hội (bình quân không quá {n} người). Doanh nghiệp tự kê khai quy mô (Nghị định 80/2021, Điều 5 và Điều 10).',
    'microSize.settings': 'Chọn loại hình tổ chức trong Cài đặt',
    'microSize.failed': 'Pacioli chưa kiểm tra được quy mô doanh nghiệp so với mức siêu nhỏ. Hãy tải lại trang để thử lại.',
    'microUntaken.title': 'Bút toán không có trong sổ bắt buộc nào',
    'microUntaken.allIn': 'Từ {from} đến {to}, mọi bút toán đều có trong ít nhất một sổ mà nhóm thuế yêu cầu.',
    'microUntaken.allInGroupDays': 'Từ {from} đến {to}, trong những ngày có nhóm thuế, mọi bút toán đều có trong ít nhất một sổ mà nhóm thuế yêu cầu.',
    'microUntaken.usual': 'Điều này là bình thường: mỗi sổ chỉ ghi một số loại bút toán. Tất cả vẫn có trong sổ cái. Bút toán kết chuyển không được tính.',
    'microUntaken.noneInNoBook': 'Mọi bút toán này đều ghi được vào một sổ tùy chọn.',
    'microUntaken.accounts': 'tài khoản {accounts}',
    'microUntaken.more': 'Xem thêm bút toán',
    'microUntaken.count.other': 'Từ {from} đến {to}, {count} bút toán không có trong sổ nào mà nhóm thuế yêu cầu.',
    'microUntaken.wouldHold.other': '(tùy chọn) ghi được {count} bút toán trong số này.',
    'microUntaken.inNoBook.other': '{count} bút toán không có trong sổ nào của Thông tư 58, kể cả sổ tùy chọn. Hãy xem lại cùng kế toán:',
    'settings.microGroup.title': 'Nhóm thuế (Thông tư 58/2026)',
    'settings.microGroup.what': 'Doanh nghiệp siêu nhỏ mở sổ theo Thông tư 58, tùy nhóm thuế: phương pháp tính thuế GTGT và thuế TNDN theo pháp luật thuế (Điều 4 khoản 1). Nhóm thay đổi từ ngày phương pháp thay đổi.',
    'settings.microGroup.state': 'Nhóm {group} ({words}), từ {date}',
    'settings.microGroup.tt132Wait':
      'Năm tài chính này bắt đầu ngày {start}, áp dụng Thông tư 132/2018, nên không có nhóm thuế: nhóm theo Thông tư 58 bắt đầu từ ngày {date}.',
    'settings.microGroup.notYet':
      'Nhóm thuế theo Thông tư 58 áp dụng cho doanh nghiệp này từ ngày {date}.',
    'settings.microGroup.next':
      'Từ ngày {date}: nhóm {group} ({words}).',
    'settings.microGroup.recorded':
      'Ghi nhận từ ngày {recorded}; áp dụng từ ngày {date}, khi bắt đầu mở sổ theo Thông tư 58.',
    'settings.microGroup.choose': 'Nhóm thuế',
    'settings.microGroup.option': 'Nhóm {group}: {words}',
    'settings.microGroup.from': 'Từ ngày',
    'settings.microGroup.required': 'Hãy chọn một nhóm.',
    'settings.microGroup.save': 'Chọn nhóm thuế',
    'settings.microGroup.saved': 'Nhóm {group} ({words}) từ {date}. Đã ghi nhận: {id}.',
    'settings.microGroup.refused.TT132_YEAR':
      'Nhóm thuế áp dụng từ {date}: nhóm thuế theo Thông tư 58/2026 bắt đầu từ năm tài chính đầu tiên doanh nghiệp áp dụng Thông tư này, còn {from} thuộc năm theo Thông tư 132/2018. Không có gì thay đổi.',
    'settings.microGroup.refused.BEFORE_BOOKS_START':
      'Nhóm thuế áp dụng từ {date}: {from} trước khi sổ sách của doanh nghiệp bắt đầu (Thông tư 58/2026). Không có gì thay đổi.',
    'settings.microGroup.ownerOnly': 'Chỉ chủ doanh nghiệp chọn nhóm thuế.',
    'settings.orgType.refused.CHANGE_PENDING': 'Loại hình đã được đặt chuyển sang {held} từ {date}. Hãy hủy thay đổi đó trước (chọn {now}). Không có gì thay đổi.',
    'settings.orgType.sElectionRule': 'Việc chọn làm công ty S (S election) có hiệu lực từ ngày đầu tiên của một năm thuế: năm mà IRS chấp nhận việc chọn đó (IRC §1362(b); Hướng dẫn Mẫu 2553, “When To Make the Election” và mục E).',
    'settings.orgType.sElectionFrom': 'Thời điểm việc chọn làm công ty S có hiệu lực',
    'settings.orgType.sElectionThisYear': 'Từ {date}, ngày đầu năm tài chính này',
    'settings.orgType.sElectionNextYear': 'Từ {date}, ngày đầu năm tài chính sau',
    'settings.orgType.sElectionLate': 'Việc chọn nộp muộn cho năm nay cũng được ghi nhận như vậy; IRS có chấp nhận nó cho năm nay hay không là việc của người lập tờ khai thuế cho bạn (Mẫu 2553 phải nộp trong vòng 2 tháng 15 ngày kể từ đầu năm; nộp muộn hơn cần được miễn vì lý do chính đáng).',
    'settings.orgType.sElectionMissing': 'Hãy chọn thời điểm việc chọn làm công ty S có hiệu lực: từ đầu năm tài chính này hoặc đầu năm sau.',
    'settings.orgType.confirmSElectionThisYear': 'Công ty được ghi nhận là công ty S từ {date}, ngày đầu năm tài chính này.',
    'settings.orgType.confirmSElectionNextYear': 'Công ty được ghi nhận là công ty S từ {date}, ngày đầu năm tài chính sau. Đến lúc đó loại hình vẫn là {now}.',
    'settings.orgType.sElectionDone': 'Đã chuyển sang {type} từ {date}, ngày đầu năm tài chính này. Đã ghi nhận: {id}.',
    'settings.orgType.sElectionSet': 'Đã đặt chuyển sang {type} từ {date}, ngày đầu năm tài chính sau. Đến lúc đó loại hình vẫn là {now}. Đã ghi nhận: {id}.',
    'settings.orgType.heldWhySElection': 'Việc chọn làm công ty S có hiệu lực từ ngày đầu tiên của một năm thuế (IRC §1362(b)), và việc chọn này được ghi nhận từ đầu năm tài chính sau. Đến lúc đó loại hình giữ nguyên như hiện tại.',
    'settings.orgType.refused.S_ELECTION_FROM_NEEDED': 'Việc chọn làm công ty S có hiệu lực từ ngày đầu tiên của một năm thuế (IRC §1362(b)): hãy chọn đầu năm tài chính này ({thisYear}) hoặc đầu năm sau ({nextYear}). Không có gì thay đổi.',
    'settings.orgType.refused.S_ELECTION_FROM_NOT_HERE': 'Chỉ chọn ngày đầu năm tài chính khi chuyển sang công ty S. Không có gì thay đổi.',
    'settings.orgType.refused.TYPE_CHANGED_THIS_YEAR': 'Năm tài chính này đã có một lần đổi loại hình, ngày {changedOn}, nên việc chọn làm công ty S không thể tính lùi về {thisYear} qua lần đó. Hãy chọn đầu năm tài chính sau, hoặc hỏi người lập tờ khai thuế cho bạn cách chia năm. Không có gì thay đổi.',
    'settings.orgType.foundationRule': 'Tờ khai của quỹ tư nhân (Mẫu 990-PF) tính cho cả một năm thuế, nên thay đổi bắt đầu từ ngày đầu tiên của một năm tài chính.',
    'settings.orgType.foundationFrom': 'Thời điểm thay đổi có hiệu lực',
    'settings.orgType.foundationPreparerInto': 'IRS có coi tổ chức là quỹ tư nhân từ ngày đó hay không là câu hỏi dành cho người lập tờ khai thuế Mỹ của bạn.',
    'settings.orgType.foundationPreparerOut': 'IRS có thôi coi tổ chức là quỹ tư nhân từ ngày đó hay không là câu hỏi dành cho người lập tờ khai thuế Mỹ của bạn.',
    'settings.orgType.foundationFromMissing': 'Hãy chọn thời điểm thay đổi có hiệu lực: từ đầu năm tài chính này hoặc đầu năm sau.',
    'settings.orgType.confirmFoundationThisYear': 'Công ty được ghi nhận là {type} từ {date}, ngày đầu năm tài chính này.',
    'settings.orgType.confirmFoundationNextYear': 'Công ty được ghi nhận là {type} từ {date}, ngày đầu năm tài chính sau. Đến lúc đó loại hình vẫn là {now}.',
    'settings.orgType.foundationDone': 'Đã chuyển sang {type} từ {date}, ngày đầu năm tài chính này. Đã ghi nhận: {id}.',
    'settings.orgType.foundationSet': 'Đã đặt chuyển sang {type} từ {date}, ngày đầu năm tài chính sau. Đến lúc đó loại hình vẫn là {now}. Đã ghi nhận: {id}.',
    'settings.orgType.foundationAccounts': 'Đã thêm cho quỹ tư nhân: {accounts}.',
    'settings.orgType.heldWhyFoundation': 'Việc chuyển sang hoặc thôi là quỹ tư nhân bắt đầu từ ngày đầu tiên của một năm tài chính, và thay đổi này được ghi nhận từ {date}. Đến lúc đó loại hình vẫn là {now}.',
    'settings.orgType.foundationAccountsStay': 'Các tài khoản đã thêm cho quỹ tư nhân vẫn ở lại trong hệ thống tài khoản.',
    'settings.orgType.refused.FOUNDATION_FROM_NEEDED': 'Việc chuyển sang quỹ tư nhân bắt đầu từ ngày đầu tiên của một năm tài chính: hãy chọn {thisYear} hoặc {nextYear}. Không có gì thay đổi.',
    'settings.orgType.refused.FOUNDATION_FROM_NEEDED_OUT': 'Việc chuyển từ quỹ tư nhân sang tổ chức phi lợi nhuận bắt đầu từ ngày đầu tiên của một năm tài chính: hãy chọn {thisYear} hoặc {nextYear}. Không có gì thay đổi.',
    'settings.orgType.refused.TYPE_CHANGED_THIS_YEAR_FOUNDATION': 'Loại hình đã đổi vào ngày {changedOn} trong năm tài chính này, nên thay đổi này không thể bắt đầu trước ngày đó, vào {thisYear}. Hãy chọn đầu năm tài chính sau, hoặc hỏi người lập tờ khai thuế Mỹ của bạn cách chia năm. Không có gì thay đổi.',
    'settings.orgType.refused.FOUNDATION_ACCOUNT_CONFLICT': '{account} đang dùng số hoặc tên mà tài khoản của quỹ tư nhân cần. Hãy đổi số hoặc tên của nó trong hệ thống tài khoản (hoặc hỏi kế toán), rồi đổi loại hình lại. Không có gì thay đổi: loại hình vẫn là {now} và không tài khoản nào được thêm.',
    'settings.orgType.refused.FOUNDATION_ACCOUNT_CLOSED': '{account} đã đóng, mà quỹ tư nhân cần nó mở. Hãy mở lại trong hệ thống tài khoản (hoặc hỏi kế toán), rồi đổi loại hình lại. Không có gì thay đổi: loại hình vẫn là {now} và không tài khoản nào được thêm.',
    'settings.orgType.refused.FOUNDATION_CHART_UNKNOWN': 'Hệ thống tài khoản của công ty không có chỗ cho các tài khoản của quỹ tư nhân: cần hệ thống tài khoản {chart}. Hãy hỏi kế toán của bạn. Không có gì thay đổi.',
    'settings.orgType.refused.clash.numberRoot': '{account} nằm trong nhóm {accountUnder}, mà quỹ tư nhân cần số {number} cho “{needs}”, trong nhóm {needsUnder}. Hãy đổi số khác cho {account} trong hệ thống tài khoản (hoặc hỏi kế toán), rồi đổi loại hình lại. Không có gì thay đổi: loại hình vẫn là {now} và không tài khoản nào được thêm.',
    'settings.orgType.refused.clash.numberKind': '{account} là {accountIs} trong nhóm {accountUnder}, mà quỹ tư nhân cần số {number} cho {needsIs}, “{needs}”. Hãy đổi số khác cho {account} trong hệ thống tài khoản (hoặc hỏi kế toán), rồi đổi loại hình lại. Không có gì thay đổi: loại hình vẫn là {now} và không tài khoản nào được thêm.',
    'settings.orgType.refused.clash.name': 'Đã có một tài khoản tên “{needs}” với số khác. Hãy đặt số {number} cho nó, hoặc đổi tên nó, trong hệ thống tài khoản (hoặc hỏi kế toán), rồi đổi loại hình lại. Không có gì thay đổi: loại hình vẫn là {now} và không tài khoản nào được thêm.',
    'settings.orgType.clashIs.group': 'một nhóm',
    'settings.orgType.clashIs.account': 'một tài khoản',
    'settings.orgType.clashFor.group': 'một nhóm',
    'settings.orgType.clashFor.account': 'một tài khoản',
    'sCorp.shareholders.title': 'Cổ đông',
    'sCorp.shareholders.on': 'Vào ngày',
    'sCorp.shareholders.onDay': 'Ai nắm giữ cổ phần vào ngày {date}',
    'sCorp.shareholders.who': 'Ai nắm giữ cổ phần',
    'sCorp.shareholders.name': 'Cổ đông',
    'sCorp.shareholders.shares': 'Số cổ phần',
    'sCorp.shareholders.percent': 'Tỷ lệ trên tổng',
    'sCorp.shareholders.pct': '{percent}%',
    'sCorp.shareholders.total': 'Tổng',
    'sCorp.shareholders.none': 'Không có cổ đông nào vào ngày {date}.',
    'sCorp.changes.title': 'Các thay đổi, mới nhất trước',
    'sCorp.changes.withdraw': 'Rút lại…',
    'sCorp.changes.withdrawWhat': 'Khi rút lại, thay đổi vẫn được giữ trong lịch sử kiểm toán và không còn được tính. Chỉ rút lại được thay đổi mới nhất của mỗi cổ đông.',
    'sCorp.changes.withdrawSend': 'Rút lại thay đổi này',
    'sCorp.changes.keep': 'Giữ lại',
    'sCorp.changes.help': 'Thay đổi không bao giờ bị ghi đè: để sửa một thay đổi trước, hãy rút lại các thay đổi sau nó, mới nhất trước, rồi ghi lại theo thứ tự ngày.',
    'sCorp.change.issued': 'Phát hành cho {party} ngày {date}: từ đó {party} nắm {shares} cổ phần.',
    'sCorp.change.transferred': 'Chuyển nhượng ngày {date} từ {from} sang {to}: được tính từ {counts}.',
    'sCorp.change.correction': 'Điều chỉnh số cổ phần của {party} từ {date}: {shares} cổ phần.',
    'sCorp.record.title': 'Ghi nhận một thay đổi',
    'sCorp.record.open': 'Ghi nhận một thay đổi…',
    'sCorp.form.cancel': 'Hủy',
    'sCorp.record.kind': 'Điều gì đã xảy ra',
    'sCorp.record.issued': 'Phát hành cổ phần mới cho một cổ đông',
    'sCorp.record.transferred': 'Một cổ đông bán hoặc tặng cổ phần cho cổ đông khác',
    'sCorp.record.party': 'Cổ đông',
    'sCorp.record.from': 'Từ (bên chuyển nhượng)',
    'sCorp.record.to': 'Sang (bên nhận)',
    'sCorp.record.partyHelp': 'Một đối tác trong công ty này, theo tên hiển thị trong danh sách. Cổ đông mới được agent của bạn thêm làm đối tác: hãy nhờ agent thêm họ (đúng tên này), rồi ghi nhận cổ phần tại đây.',
    'sCorp.record.partyMissing': 'Hãy nêu tên cổ đông.',
    'sCorp.record.sameParty': 'Chuyển nhượng phải sang một cổ đông khác.',
    'sCorp.record.shares': 'Số cổ phần',
    'sCorp.record.sharesBad': 'Số cổ phần là số nguyên, từ 1 trở lên.',
    'sCorp.record.dateIssue': 'Ngày phát hành',
    'sCorp.record.dateSale': 'Ngày chuyển nhượng',
    'sCorp.record.dateMissing': 'Hãy nhập ngày.',
    'sCorp.record.counts': 'Chuyển nhượng ngày {date} được tính từ {counts}: bên chuyển nhượng vẫn nắm cổ phần trong ngày chuyển nhượng.',
    'sCorp.record.save': 'Ghi nhận thay đổi',
    'sCorp.saved.issued': 'Đã phát hành {shares} cổ phần mới cho {party} ngày {date}. Đã ghi nhận: {id}.',
    'sCorp.saved.transferred': 'Đã chuyển {shares} cổ phần từ {from} sang {to} ngày {date}; được tính từ {counts}. Đã ghi nhận: {id}.',
    'sCorp.saved.withdrawn': 'Đã rút lại: {change} Đã ghi nhận: {id}.',
    'sCorp.aaa.title': 'AAA đầu năm',
    'sCorp.aaa.open': 'Nêu AAA đầu năm…',
    'sCorp.aaa.what': 'Tài khoản điều chỉnh lũy kế (AAA) đầu năm tài chính: số cuối năm trước (Schedule M-2, dòng 8, cột (a)), như đã nộp. Mẫu 1120-S bắt đầu AAA của năm từ số này; Pacioli không bao giờ tự đoán.',
    'sCorp.aaa.stated': 'Năm tài chính từ {date}: {amount}',
    'sCorp.aaa.none': 'Chưa nêu số nào.',
    'sCorp.aaa.year': 'Năm tài chính (năm bắt đầu)',
    'sCorp.aaa.yearBad': 'Một năm, ví dụ 2026.',
    'sCorp.aaa.amount': 'AAA đầu năm (có thể âm)',
    'sCorp.aaa.first': 'Nếu {year} là năm đầu tiên công ty là công ty S, hãy nêu 0. Để trống để xóa số đã nêu trước đó.',
    'sCorp.aaa.amountBad': 'Đô la và xu, ví dụ 12500.00 hoặc -300.00.',
    'sCorp.aaa.save': 'Nêu AAA đầu năm',
    'sCorp.saved.aaa': 'AAA đầu năm tài chính từ {date}: {amount}. Đã ghi nhận: {id}.',
    'sCorp.saved.aaaCleared': 'Đã xóa AAA đầu năm tài chính từ {date}. Đã ghi nhận: {id}.',
    'sCorp.codes.title': 'Cổ đông có trong bảng lương',
    'sCorp.codes.open': 'Đặt mã bảng lương…',
    'sCorp.codes.what': 'Nhân viên nào trong bảng lương là cổ đông nào, theo mã ẩn danh trên bảng lương. Mẫu 1120-S kiểm tra rằng cổ đông làm việc cho công ty có được trả lương.',
    'sCorp.codes.stated': '{party}: mã bảng lương {code}',
    'sCorp.codes.none': 'Chưa có cổ đông nào được gắn với nhân viên trong bảng lương.',
    'sCorp.codes.party': 'Cổ đông',
    'sCorp.codes.code': 'Mã của họ trên bảng lương',
    'sCorp.codes.help': 'Chữ, số, - và _, tối đa 40 ký tự: chỉ mã, không bao giờ là tên hay số giấy tờ. Để trống để xóa mã đã nêu trước đó.',
    'sCorp.codes.codeBad': 'Dùng mã trên bảng lương: chữ, số, - và _, tối đa 40 ký tự.',
    'sCorp.codes.save': 'Lưu mã bảng lương',
    'sCorp.saved.code': 'Mã bảng lương của {party} là {code}. Đã ghi nhận: {id}.',
    'sCorp.saved.codeCleared': '{party} hiện không còn mã bảng lương. Đã ghi nhận: {id}.',
    'sCorp.ownerOnly': 'Chỉ chủ sở hữu ghi nhận cổ đông, AAA đầu năm và mã bảng lương.',
    'sCorp.refused.notYet': 'Ngày {day} công ty này chưa là công ty S ({type}); công ty là công ty S từ {from}. Hãy dùng {from} hoặc một ngày sau đó. Không có gì thay đổi.',
    'sCorp.refused.notAnSCorp': 'Ngày {day} công ty này không phải công ty S ({type}); các mục này chỉ ghi nhận cho công ty S, từ ngày công ty là công ty S. Không có gì thay đổi.',
    'sCorp.refused.outOfOrder': '{party} đã có thay đổi sau đó: {later} Thay đổi không bao giờ bị ghi đè: hãy rút lại các thay đổi sau, mới nhất trước, ghi nhận thay đổi ngày {date}, rồi ghi lại chúng. Không có gì thay đổi.',
    'sCorp.refused.notHeld': 'Ngày {date} {party} nắm {held} cổ phần, nên không thể chuyển {shares}. Không có gì thay đổi.',
    'sCorp.refused.notLatest': 'Thay đổi được rút lại theo thứ tự mới nhất trước; hãy rút lại thay đổi này trước: {later} Không có gì thay đổi.',
    'sCorp.refused.aaaBeforeBooks': 'Năm tài chính {year} bắt đầu trước sổ sách của công ty, vốn bắt đầu từ {books}. Hãy nêu AAA cuối năm {previous} làm AAA đầu năm tài chính {first} (0 nếu {first} là năm đầu tiên của công ty). Không có gì thay đổi.',
    'sCorp.refused.codeTaken': 'Mã bảng lương này đã được nêu cho {party}: mỗi mã là một nhân viên. Không có gì thay đổi.',
    'sCorp.refused.noParty': '“{party}” không phải là đối tác trong công ty này. Cổ đông mới được agent của bạn thêm làm đối tác: hãy nhờ agent thêm họ (đúng tên này), rồi ghi nhận lại cổ phần. Không có gì thay đổi.',
    'partners.title': 'Thành viên',
    'partners.today.title': 'Thành viên hôm nay',
    'partners.today.partner': 'Thành viên',
    'partners.today.type': 'Loại',
    'partners.today.profit': 'Lãi',
    'partners.today.losses': 'Lỗ',
    'partners.today.since': 'Thành viên từ ngày',
    'partners.today.none': 'Chưa ghi nhận thành viên nào. Hãy ghi nhận mọi thành viên từ ngày đầu tiên của công ty hợp danh, với tổng các phần bằng 100%.',
    'partners.today.left': 'Đã rời: {party}, ngày cuối {date}.',
    'partners.type.general': 'Thành viên hợp danh',
    'partners.type.limited': 'Thành viên góp vốn',
    'partners.type.llcMember': 'Thành viên LLC',
    'partners.typeIn.general': 'hợp danh',
    'partners.typeIn.limited': 'góp vốn',
    'partners.typeIn.llcMember': 'thành viên LLC',
    'partners.change.from': 'Từ {date}',
    'partners.change.share': '{party} ({type}): {percent} lãi và lỗ',
    'partners.change.shares': '{party} ({type}): {profit} lãi, {loss} lỗ',
    'partners.change.left': '{party} rời đi ngày {date}: không còn phần chia từ {from}.',
    'partners.changes.capital': 'Thành viên rời đi vẫn giữ vốn của mình trên tài khoản Partners’ Capital cho đến khi được chi trả; khoản chi trả ghi tên thành viên đó.',
    'partners.changes.title': 'Các thay đổi',
    'partners.changes.withdraw': 'Rút lại…',
    'partners.changes.withdrawWhat': 'Rút lại sẽ hủy thay đổi này: các tỷ lệ trước nó được tính lại. Thay đổi vẫn nằm trong lịch sử kiểm toán, được đánh dấu là đã rút lại.',
    'partners.changes.withdrawSend': 'Rút lại thay đổi này',
    'partners.changes.keep': 'Giữ lại',
    'partners.changes.help': 'Các thay đổi được rút lại theo thứ tự mới nhất trước. Để sửa một thay đổi trước, hãy rút lại các thay đổi sau nó, ghi nhận bản sửa, rồi ghi nhận lại chúng.',
    // task u126 (issue 123): how Form 1065 splits a year with a change.
    'partners.alloc.title': 'Chia năm khi tỷ lệ lãi, lỗ thay đổi',
    'partners.alloc.what': 'Khi tỷ lệ lãi, lỗ thay đổi trong năm, Mẫu 1065 chia năm đó tại mỗi lần thay đổi (khóa sổ tạm thời), trừ khi các thành viên đã thỏa thuận bằng văn bản chia theo số ngày: hãy ghi điều đó ở đây cho năm đó. Bút toán khóa sổ cuối năm của sổ sách chia năm theo số ngày, nên tờ khai có thể khác sổ sách. Người lập tờ khai thuế Mỹ của bạn kiểm tra tờ khai dùng cách nào.',
    'partners.alloc.year.interim': '{year}: khóa sổ tạm thời.',
    'partners.alloc.year.proration': '{year}: chia theo số ngày, đã chọn bằng văn bản ngày {date}.',
    'partners.alloc.others': 'Các năm khác: khóa sổ tạm thời.',
    'partners.alloc.none': 'Mọi năm đều dùng cách khóa sổ tạm thời.',
    'partners.alloc.open': 'Ghi cách chia cho một năm…',
    'partners.alloc.taxYear': 'Năm thuế',
    'partners.alloc.method': 'Cách chia năm',
    'partners.alloc.interim': 'Khóa sổ tạm thời (mặc định)',
    'partners.alloc.proration': 'Chia theo số ngày, theo lựa chọn bằng văn bản của các thành viên',
    'partners.alloc.selectedOn': 'Ngày các thành viên chọn bằng văn bản',
    'partners.alloc.selectedOnHelp': 'Chậm nhất là hạn nộp tờ khai kể cả gia hạn: {due}.',
    'partners.alloc.whyProration': 'Nơi lưu văn bản lựa chọn',
    'partners.alloc.whyInterim': 'Lý do',
    'partners.alloc.whyHelpProration': 'Ví dụ: biên bản đồng ý của các thành viên, trong sổ biên bản. Đây cũng là lý do ghi trong nhật ký.',
    'partners.alloc.whyHelpInterim': 'Ví dụ: các thành viên giữ cách mặc định. Đây cũng là lý do ghi trong nhật ký.',
    'partners.alloc.yearSpan': '{year} ({from} – {to})',
    'partners.alloc.save': 'Ghi cách chia',
    'partners.alloc.cancel': 'Hủy',
    'partners.alloc.dateMissing': 'Hãy nhập ngày các thành viên chọn chia theo số ngày bằng văn bản. Nếu không có, năm đó dùng cách khóa sổ tạm thời.',
    'partners.alloc.dateLate': 'Lựa chọn cho năm {year} phải được đưa ra chậm nhất ngày {due}, hạn nộp tờ khai kể cả gia hạn. Lựa chọn muộn hơn không được tính, nên năm {year} vẫn khóa sổ tạm thời.',
    'partners.alloc.dateEarly': 'Lựa chọn cho năm {year} được đưa ra trong năm đó hoặc sau đó; ngày này trước khi năm bắt đầu ({from}).',
    'partners.alloc.whyMissing': 'Hãy cho biết nơi lưu văn bản lựa chọn, hoặc lý do, để có thể kiểm tra sau này.',
    'partners.alloc.saved': 'Đã ghi: {what} Mục nhật ký {id}.',
    'partners.alloc.savedNoId': 'Đã ghi: {what}',
    'partners.alloc.same': 'Không có gì thay đổi: {what}',
    'partners.notes.title': 'Pacioli dùng các tỷ lệ này thế nào',
    'partners.notes.accounts':
      'Mọi thành viên dùng chung một tài khoản Partners’ Capital và một tài khoản Partners’ Drawings. Mỗi dòng ghi tên thành viên của dòng đó, nên sổ cái theo thành viên cho thấy số dư riêng của từng người (số liệu sổ sách).',
    'partners.notes.guaranteedPayments':
      'Khoản thanh toán bảo đảm là khoản công ty hợp danh trả cho thành viên vì công việc hoặc vì việc dùng vốn của họ, dù lãi bao nhiêu (Schedule K-1, ô 4a và 4b).',
    'partners.notes.split':
      'Khi tỷ lệ thay đổi trong năm, bút toán khóa sổ cuối năm của Pacioli chia kết quả sổ sách theo số ngày. Bản xem trước Mẫu 1065 thì chia năm tại mỗi lần thay đổi (khóa sổ tạm thời, cách mặc định theo quy định thi hành mục 706), trừ khi chủ sở hữu ghi nhận rằng các thành viên đã chọn bằng văn bản chia theo số ngày cho năm đó. Người lập tờ khai tại Mỹ của bạn kiểm tra tờ khai dùng cách nào.',
    'partners.record.openFirst': 'Ghi nhận các thành viên…',
    'partners.record.open': 'Ghi nhận thay đổi thành viên…',
    'partners.record.titleFirst': 'Các thành viên',
    'partners.record.title': 'Thay đổi thành viên',
    'partners.record.from': 'Từ ngày',
    'partners.record.fromHelpFirst': 'Ngày đầu tiên các tỷ lệ này được tính: thường là ngày đầu tiên của công ty hợp danh trong sổ sách này.',
    'partners.record.fromHelp': 'Ngày đầu tiên các tỷ lệ mới được tính. Ngày này phải sau thay đổi mới nhất ({date}).',
    'partners.record.fromMissing': 'Hãy nhập ngày đầu tiên các tỷ lệ này được tính.',
    'partners.record.afterLatest': '“Từ ngày” phải sau {date}, ngày của thay đổi mới nhất. Để dùng một ngày sớm hơn, hãy rút lại các thay đổi từ ngày đó trở đi, mới nhất trước, rồi ghi nhận lại từ ngày đó.',
    'partners.record.partner': 'Thành viên',
    'partners.record.type': 'Loại',
    'partners.record.profit': 'Phần lãi (%)',
    'partners.record.losses': 'Phần lỗ (%)',
    'partners.record.sameAsProfit': 'Như phần lãi',
    'partners.record.remove': 'Bỏ',
    'partners.record.removeOne': 'Bỏ {party}',
    'partners.record.add': 'Thêm thành viên',
    'partners.record.help': 'Hãy nhập mọi thành viên từ ngày đó. Thành viên bạn bỏ ra là đã rời đi: ngày cuối của họ là ngày hôm trước.',
    'partners.record.partyHelp': 'Một đối tác trong công ty này, theo tên hiển thị trong danh sách. Thành viên mới được agent của bạn thêm làm đối tác: hãy nhờ agent thêm họ (đúng tên này), rồi ghi nhận các thành viên tại đây.',
    'partners.record.totals': 'Lãi {profit} · Lỗ {losses}',
    'partners.record.notWhole': 'Tổng các phần {which} là {total}, không phải 100%.',
    'partners.record.ofProfit': 'lãi',
    'partners.record.ofLosses': 'lỗ',
    'partners.record.partyMissing': 'Hãy nhập tên thành viên.',
    'partners.record.twice': '{party} được nhập hai lần: mỗi thành viên chỉ nhập một lần.',
    'partners.record.shareBad': 'Mỗi phần là tỷ lệ phần trăm từ 0 đến 100, tối đa hai chữ số thập phân (ví dụ 33,33).',
    'partners.record.save': 'Ghi nhận các thành viên này',
    'partners.saved.recorded': 'Đã lưu các tỷ lệ từ {date}. Đã ghi nhận: {id}.',
    'partners.saved.left': '{party} đã rời: ngày cuối của họ là {date}.',
    'partners.saved.withdrawn': 'Đã rút lại: thay đổi từ {date}. Đã ghi nhận: {id}.',
    'partners.refused.noParty': '“{party}” không phải là đối tác trong công ty này. Hãy nhờ agent của bạn thêm họ làm đối tác (đúng tên này), rồi ghi nhận lại các thành viên. Không có gì thay đổi.',
    'forms.statement.trialBalanceTT133': 'bảng cân đối tài khoản (TT133)',
    'forms.tie.columns': 'Dòng {line}: {leftColumn} là {leftAmount} và {rightColumn} là {rightAmount}, chênh lệch {difference}.',
    'forms.pdf': 'Lưu thành PDF',
    'credentials.read.form': 'Biểu mẫu báo cáo {form}',
    'credentials.read.formPdf': 'Biểu mẫu báo cáo {form} (PDF)',
    'nav.pitReturn': 'Tờ khai thuế TNCN (05/KK, 05/QTT)',
    'nav.citQuarters': 'Thuế TNDN tạm nộp theo quý',
    'nav.citReturn': 'Quyết toán TNDN',
    'pitReturn.title': 'Tờ khai thuế TNCN 05/KK-TNCN và 05/QTT-TNCN',
    'pitReturn.runsFrom': 'Sổ sách ghi lương theo tài khoản, không theo từng người, nên các tờ khai này được lập từ bảng lương của quý hoặc của năm do bạn nhập dưới đây: mỗi dòng một người lao động, theo mã ẩn danh. Dán bảng lương cả năm một lần thì dùng được cho cả các quý của năm đó. Pacioli chỉ đọc các cột dưới đây để tính tờ khai và không lưu lại gì; tên hay các cột khác chỉ nằm trên trang này.',
    'pitReturn.region': 'Vùng lương tối thiểu',
    'pitReturn.regionChoose': 'Chọn vùng',
    'pitReturn.regionN': 'Vùng {region}',
    'pitReturn.regionHelp': 'Vùng của công ty quyết định mức trần bảo hiểm thất nghiệp, nên ảnh hưởng thu nhập chịu thuế.',
    'pitReturn.runs': 'Bảng lương của kỳ {period}',
    'pitReturn.runsHelp': 'Dán từ bảng tính hoặc CSV, có dòng tiêu đề. Tiêu đề có thể là tên dưới đây, bằng tiếng Việt, tiếng Anh hoặc tiếng Ba Lan, hoặc như trong tệp mẫu; bốn cột đầu là bắt buộc. Số tiền tính bằng đồng: “25.000.000”, “25,000,000” và phần “,00” ở cuối đều được đọc như nhau.',
    'pitReturn.runColumnsTitle': 'Các cột',
    'pitReturn.runColNeeded': 'bắt buộc',
    'pitReturn.runCol.month': 'Tháng',
    'pitReturn.runColWhat.month': 'Tháng lương: 2026-10, hoặc chỉ 10.',
    'pitReturn.runCol.code': 'Mã NV',
    'pitReturn.runColWhat.code': 'Mã ẩn danh của người lao động, như NV001: không bao giờ là tên hay số giấy tờ.',
    'pitReturn.runCol.grossPay': 'Lương gộp',
    'pitReturn.runColWhat.grossPay': 'Tổng lương của tháng trước thuế và bảo hiểm, gồm cả phần miễn thuế.',
    'pitReturn.runCol.dependants': 'Người phụ thuộc',
    'pitReturn.runColWhat.dependants': 'Số người phụ thuộc đã đăng ký (để trống là 0).',
    'pitReturn.runCol.insuranceSalary': 'Lương đóng bảo hiểm',
    'pitReturn.runColWhat.insuranceSalary': 'Lương đóng bảo hiểm, nếu khác lương gộp.',
    'pitReturn.runCol.taxExemptPay': 'Phần miễn thuế',
    'pitReturn.runColWhat.taxExemptPay': 'Phần lương được miễn thuế; không tính vào thu nhập chịu thuế.',
    'pitReturn.runCol.resident': 'Cư trú',
    'pitReturn.runColWhat.resident': 'có hoặc không (yes/no): không với cá nhân không cư trú, thuế suất 20% (để trống là có).',
    'pitReturn.show': 'Xem tờ khai',
    'pitReturn.template': 'Tải mẫu',
    'pitReturn.problemsTitle': 'Chưa gửi gì. Hãy sửa bảng lương:',
    'pitReturn.problem.line': 'Dòng {line}: {problem}',
    'pitReturn.problem.region': 'Chọn vùng lương tối thiểu.',
    'pitReturn.problem.empty': 'Dán bảng lương: một dòng tiêu đề, rồi mỗi dòng một người lao động.',
    'pitReturn.problem.columns': 'dòng tiêu đề thiếu {columns}.',
    'pitReturn.problem.month': '“{month}” không phải là tháng của {quarter}: hãy ghi tháng dạng {example} hoặc {number}.',
    'pitReturn.problem.code': '“{code}” không phải mã ẩn danh: chữ, số, “-” và “_”, không có khoảng trắng, không có dãy từ 9 chữ số trở lên (không bao giờ là tên, số giấy tờ hay tài khoản ngân hàng).',
    'pitReturn.problem.amount': '{column} không phải số tiền tính bằng đồng.',
    'pitReturn.problem.dependants': 'dependants “{value}” không phải số từ 0 đến 20.',
    'pitReturn.problem.resident': 'resident “{value}” không phải yes hoặc no.',
    'pitReturn.problem.twice': '{code} có hai lần trong {month}.',
    'pitReturn.refused.beforeForm': 'Pacioli lập tờ khai này từ quý 3/2026, theo Thông tư 89/2026. Các quý trước dùng mẫu có hiệu lực trước đó, Pacioli chưa đối chiếu.',
    'pitReturn.refused.quarterly': 'Mẫu 05/KK-TNCN khai theo quý, không theo tháng (Thông tư 89/2026 Điều 22.1(a)).',
    "pitReturn.refused.notVietnam": "Tờ khai này dành cho công ty tại Việt Nam.",
    'pitReturn.people.other': '{count} người',
    'pitReturn.period': 'Quý từ {from} đến {to}, bằng {currency}.',
    'pitReturn.line.15': 'Tổng số người lao động',
    'pitReturn.line.16': 'Trong đó: Cá nhân cư trú có hợp đồng lao động',
    'pitReturn.line.17': 'Tổng số cá nhân đã khấu trừ thuế',
    'pitReturn.line.18': 'Cá nhân cư trú',
    'pitReturn.line.19': 'Cá nhân không cư trú',
    'pitReturn.line.20': 'Tổng thu nhập chịu thuế trả cho cá nhân',
    'pitReturn.line.21': 'Cá nhân cư trú',
    'pitReturn.line.22': 'Cá nhân không cư trú',
    'pitReturn.line.29': 'Tổng thu nhập chịu thuế trả cho cá nhân thuộc diện phải khấu trừ thuế',
    'pitReturn.line.30': 'Cá nhân cư trú',
    'pitReturn.line.31': 'Cá nhân không cư trú',
    'pitReturn.line.32': 'Thu nhập tính thuế',
    'pitReturn.line.33': 'Cá nhân cư trú',
    'pitReturn.line.34': 'Cá nhân không cư trú',
    'pitReturn.line.35': 'Số thuế thu nhập cá nhân phải khấu trừ trong kỳ',
    'pitReturn.line.42': 'Tổng số thuế thu nhập cá nhân đã khấu trừ',
    'pitReturn.line.43': 'Cá nhân cư trú',
    'pitReturn.line.44': 'Cá nhân không cư trú',
    'pitReturn.secondaryWhy': '{lines}: mẫu không định nghĩa “thuộc diện phải khấu trừ thuế”; ở đây hiểu là những người đã bị khấu trừ thuế. Kế toán Việt Nam xác nhận.',
    'pitReturn.notFilled.23': 'Bảo hiểm nhân thọ và bảo hiểm không bắt buộc khác mua của doanh nghiệp bảo hiểm không thành lập tại Việt Nam: bảng lương không có, nên là 0.',
    'pitReturn.notFilled.24': 'Thu nhập được miễn theo từng loại: bảng lương không cho biết. Phần thu nhập không chịu thuế bị loại khỏi [20]; kế toán xác định phần nào thuộc [24]–[28].',
    'pitReturn.notFilled.36': 'Thuế được miễn giảm (nhân lực công nghệ cao, công nghiệp số và các trường hợp khác): không có trong bảng lương, nên là 0 và [42] = [35].',
    'pitReturn.peopleTitle': 'Người lao động',
    'pitReturn.peopleWhat': 'Theo mã ẩn danh, tính lại từ bảng lương.',
    'pitReturn.col.code': 'Mã',
    'pitReturn.col.months': 'Tháng',
    'pitReturn.col.taxable': 'Thu nhập chịu thuế',
    'pitReturn.col.assessable': 'Thu nhập tính thuế',
    'pitReturn.col.tax': 'Thuế đã khấu trừ',
    'pitReturn.nonResident': 'Không cư trú',
    'pitReturn.ledgerTitle': 'Đối chiếu sổ cái ({account})',
    'pitReturn.ledgerTotals': 'Đã khấu trừ trên sổ: {ledger}; khai ở [{line}]: {declared}.',
    'pitReturn.col.month': 'Tháng lương',
    'pitReturn.col.fromRuns': 'Theo bảng lương',
    'pitReturn.ledger.late': 'Ghi sổ sau tháng lương',
    'pitReturn.ledger.otherQuarter': 'Ghi sổ trong quý này cho lương của quý khác (loại ra)',
    'pitReturn.ledger.differences': 'Không phải khấu trừ cũng không phải nộp thuế',
    'pitReturn.ledger.payments': 'Nộp thuế (loại ra)',
    'pitReturn.ledger.withheld': 'lương {month}, ghi sổ {date}: {amount}',
    'pitReturn.ledger.paid': 'nộp {date}: {amount}',
    'pitReturn.ledger.difference': '{date}: {amount}',
    'pitReturn.issue.PIT_POSTED_LATE': 'Một số khoản khấu trừ được ghi sổ sau tháng lương: tờ khai tính chúng vào tháng lương. Kế toán xác nhận tháng chi trả.',
    'pitReturn.issue.PIT_OTHER_QUARTER': 'Một số bút toán ghi trong quý này thuộc lương của quý khác, nên bị loại ra.',
    'pitReturn.issue.LEDGER_DIFFERS': 'Sổ cái khác với bảng lương ở một số tháng.',
    'pitReturn.choosePeriod': 'Kỳ tính thuế',
    'pitReturn.monthsUsed': 'Bảng lương đã dùng: tháng {months}.',
    'pitReturn.monthsLeft': 'Các tháng khác bạn đã dán ({months}) không thuộc kỳ {period} nên không được tính.',
    'pitReturn.nothingToCheck': 'Không có điểm nào cần xem lại.',
    'pitReturn.goLedger': 'Xem phần đối chiếu sổ cái',
    'pitReturn.problem.otherMonths': 'Không có dòng nào thuộc kỳ {period}: các dòng này là của tháng {months}.',
    'pitReturn.problem.residency': '{code} được ghi khác nhau về tình trạng cư trú ở dòng này và dòng {line}. Hãy ghi giống nhau ở mọi dòng.',
    'pitReturn.refused.tooLarge': 'Bảng lương này vượt quá mức Pacioli đọc được trong một lần (1 MB, khoảng 800 người lao động cho cả năm). Chưa có gì được đọc. Các quý vẫn dùng được: chọn một quý thì chỉ các tháng của quý đó được gửi.',
    'pitReturn.issue.PIT_OTHER_YEAR': 'Một số bút toán ghi trong năm này thuộc lương của năm khác, nên bị loại ra.',
    'pitYear.period': 'Năm từ {from} đến {to}, bằng {currency}.',
    'pitYear.monthsMissing': 'Không có bảng lương của tháng {months}.',
    'pitYear.check.missing': 'Bạn chưa nhập bảng lương của tháng {months}. Nếu có trả lương trong các tháng đó, hãy nhập thêm: thiếu chúng thì đây chưa phải là số liệu của cả năm.',
    'pitReturn.check.missing': 'Bạn chưa nhập bảng lương của tháng {months}. Nếu có trả lương trong các tháng đó, hãy nhập thêm: thiếu chúng thì đây chưa phải là số liệu của cả quý.',
    'pitYear.check.quarters': 'Số đã nộp tờ khai khác với bảng lương ở {quarters}. Hãy kiểm tra bảng lương, hoặc hỏi kế toán xem có cần khai bổ sung cho quý đó không.',
    'pitYear.goPayroll': 'Đến bảng lương',
    'pitYear.goQuarters': 'Xem bốn quý',
    'pitYear.line.21': 'Cá nhân giảm trừ gia cảnh',
    'pitYear.notFilled.20': 'Cá nhân được miễn, giảm theo Hiệp định tránh đánh thuế hai lần: bảng lương không cho biết, nên là 0.',
    'pitYear.notFilled.25': 'Bảo hiểm nhân thọ và bảo hiểm không bắt buộc khác mua của doanh nghiệp bảo hiểm không thành lập tại Việt Nam: bảng lương không có, nên là 0.',
    'pitYear.notFilled.26': 'Thu nhập được miễn theo từng loại: bảng lương không cho biết. Phần thu nhập không chịu thuế bị loại khỏi [22]; kế toán xác định phần nào thuộc các chỉ tiêu này.',
    'pitYear.notFilled.37': 'Quyết toán thay cho người lao động ủy quyền: cần giấy ủy quyền của từng người (mẫu 08/UQ-QTT-TNCN) và tính lại thuế cả năm của họ. Pacioli không làm phần này: kế toán thực hiện.',
    'pitYear.quartersTitle': 'Bốn quý và số đã khai',
    'pitYear.quartersWhat': 'Bạn có thể nhập số thuế đã khấu trừ trên từng tờ khai đã nộp để so sánh. Số này chỉ nằm trên trang này và không được lưu. Chênh lệch là số đã khai trừ số theo bảng lương.',
    'pitYear.filed': 'Đã khai',
    'pitYear.filedFor': 'Số thuế đã khấu trừ, theo tờ khai đã nộp của {quarter}',
    'pitYear.filedWrong': 'Không phải số tiền tính bằng đồng.',
    'pitYear.from42': '[42] trên tờ khai 05/KK-TNCN đã nộp',
    'pitYear.fromOld': 'Tổng số thuế đã khấu trừ trên mẫu dùng trước tháng 7/2026',
    'pitYear.total': 'Cả năm',
    'pitYear.ledgerOther': 'Ghi sổ trong năm này cho lương của năm khác (loại ra)',
    'pitYear.annexTitle': 'Người lao động: phụ lục 05-1/BK-QTT-TNCN',
    'pitYear.annexWhat': 'Cá nhân cư trú, theo mã ẩn danh, tính lại từ bảng lương.',
    'pitYear.nonResidents.other': '{count} cá nhân không cư trú không có trong phụ lục này nhưng có trong tờ khai: số thuế {tax}, ở [33] và [35]. Họ được kê trên phụ lục 05-2, Pacioli không lập phụ lục này.',
    'pitYear.nonResidentsNoTax.other': '{count} cá nhân không cư trú không có trong phụ lục này nhưng có trong tờ khai; không khấu trừ thuế. Họ được kê trên phụ lục 05-2, Pacioli không lập phụ lục này.',
    'pitYear.totalPeople.other': '{count} người lao động',
    'pitYear.showAll': 'Hiện tất cả {count}',
    'pitYear.col.12': 'Thu nhập chịu thuế',
    'pitYear.col.15': 'Số người phụ thuộc',
    'pitYear.col.16': 'Giảm trừ gia cảnh',
    'pitYear.col.18': 'Bảo hiểm được trừ',
    'pitYear.col.20': 'Thu nhập tính thuế',
    'pitYear.col.21': 'Thuế đã khấu trừ',
    'pitYear.annexNotFilledTitle': 'Phần kế toán điền trong phụ lục',
    'pitYear.annexNotFilled.07': 'Họ tên, mã số thuế và số định danh: Pacioli chỉ dùng mã ẩn danh. Kế toán điền từ hồ sơ lương.',
    'pitYear.annexNotFilled.10': 'Người ủy quyền quyết toán thay và người nước ngoài ủy quyền dưới 12 tháng: bảng lương không cho biết.',
    'pitYear.annexNotFilled.13': 'Thu nhập được miễn theo Hiệp định hoặc hợp đồng dầu khí: là 0 với mọi người vì bảng lương không cho biết, nên không hiện các cột này.',
    'pitYear.annexNotFilled.17': 'Giảm trừ từ thiện, nhân đạo, khuyến học và quỹ hưu trí tự nguyện: bảng lương không cho biết, nên là 0.',
    'pitYear.annexNotFilled.22': 'Kết quả quyết toán thay cho cá nhân: thuộc phần [37]–[45], do kế toán thực hiện.',
    'citQuarters.title': 'Thuế TNDN tạm nộp theo quý',
    // issue 112: a household business's page.
    'household.pitStaff': 'Nếu bạn trả lương cho người lao động, thuế khấu trừ từ lương có tờ khai riêng:',
    'nav.household': 'Sổ thu chi và thuế hộ kinh doanh',
    'household.title': 'Sổ thu chi và thuế hộ kinh doanh',
    'household.preview': 'Bản xem trước từ sổ sách. Pacioli không nộp hồ sơ: số thuế dưới đây tính từ sổ sách, để bạn và kế toán kiểm tra.',
    'household.moneyIn': 'Tiền vào',
    'household.moneyOut': 'Tiền ra',
    'household.cashNote': 'Tiền mặt và tiền gửi ngân hàng trong kỳ. Tiền chuyển qua lại giữa két và ngân hàng không tính là vào hay ra.',
    'household.threshold': 'Doanh thu so với ngưỡng 1 tỷ đồng',
    'household.thresholdNoYear': 'Ngưỡng doanh thu mới được đối chiếu cho năm 2026 và 2027; Pacioli không hiển thị ngưỡng cho năm này.',
    'household.revenueToDate': 'Doanh thu năm {year} đến ngày {day}: {amount}',
    'household.revenueToToday': 'Doanh thu năm {year} đến hôm nay ({day}): {amount}',
    'household.status.under': 'Dưới ngưỡng',
    'household.status.near': 'Sắp đến ngưỡng',
    'household.status.crossed': 'Đã vượt ngưỡng',
    'household.status.overAllYear': 'Vượt ngưỡng cả năm',
    'household.limit': 'Ngưỡng {amount}/năm; đã đạt {percent}% ({basis})',
    'household.crossedOn': 'Vượt ngưỡng từ ngày {day}.',
    'household.einvoiceRegisterBy': 'Đăng ký sử dụng hóa đơn điện tử chậm nhất ngày {by}: 30 ngày kể từ ngày cuối cùng của {quarter}, quý doanh thu lũy kế trong năm vượt 01 tỷ đồng (Nghị định 141/2026, Điều 1 khoản 2). Tính theo ngày lịch, không dời ngày khi trùng ngày nghỉ.',
    'household.taxStatusCorrection': 'Đây là sửa lại dòng từ ngày {day} đã nhập nhầm',
    'household.taxStatusCorrectionHelp': 'Chỉ sửa được trong hôm nay, ngày đã nhập. Dòng cũ vẫn được giữ, việc sửa được ghi lại cùng lý do. Nếu là đổi phương pháp thì không đánh dấu ô này.',
    'household.taxStatusCorrectionHint': 'Nếu dòng từ ngày {day} là nhập nhầm trong hôm nay, hãy đánh dấu “Đây là sửa lại dòng” rồi lưu lại.',
    'household.taxStatusCorrectionTick': 'Để sửa, hãy đánh dấu “Đây là sửa lại dòng” rồi lưu lại.',
    'household.taxStatusTakeBack': 'Đổi lại “{status}” từ ngày {day}',
    'household.taxStatusTakeBackPick': 'Để đổi lại “{status}” từ ngày {day}, hãy chọn tình trạng khác. Làm được đến hết ngày {until}.',
    'household.taxStatusTakeBackHelp': 'Làm được đến hết ngày {until}, miễn là chưa khai kỳ nào của năm 2027 theo dòng này. Pacioli không biết bạn đã khai kỳ nào. Dòng cũ vẫn được giữ, việc đổi lại được ghi cùng lý do.',
    'household.taxStatusTakenBack': 'Đã đổi lại. Từ ngày {day}: {status}. Đã ghi vào nhật ký thao tác.',
    'household.taxStatusTakeBackTick': 'Đã có dòng từ ngày {day}. Để thay dòng đó, hãy đánh dấu “Đổi lại” ở trên rồi lưu.',
    'household.priorYearOver': 'Năm trước ({year}) doanh thu {amount}, vượt ngưỡng.',
    'household.taxStatus': 'Tình trạng thuế',
    'household.since': 'từ ngày {day}',
    'household.pdf': 'Tải sổ (PDF)',
    'household.bookEmpty': 'Không có doanh thu trong kỳ.',
    'home.household.crossed': 'Doanh thu đã vượt 1 tỷ đồng từ ngày {day}: phải dùng hóa đơn điện tử có mã của cơ quan thuế.',
    'home.household.overAllYear': 'Doanh thu năm trước đã trên 1 tỷ đồng: phải dùng hóa đơn điện tử có mã của cơ quan thuế.',
    'home.household.near': 'Doanh thu năm nay đạt {percent}% ngưỡng 1 tỷ đồng.',
    'home.household.open': 'Xem sổ thu chi hộ kinh doanh',
    'household.taxStatusUnsetOwner': 'Chưa chọn. Chọn bằng nút Thay đổi.',
    'household.taxStatusUnsetOther': 'Chưa chọn. Chủ hộ chọn trong Cài đặt.',
    'household.taxStatusChoose': 'Chọn tình trạng thuế',
    'household.taxStatusName.notSubject': 'Không phải nộp thuế GTGT, thuế TNCN',
    'household.taxStatusName.revenuePercent': 'Nộp thuế GTGT, thuế TNCN theo tỷ lệ % trên doanh thu',
    'household.taxStatusName.taxableIncome': 'Thuế GTGT theo tỷ lệ % trên doanh thu, thuế TNCN trên thu nhập tính thuế',
    'household.taxStatusNone': 'chưa chọn tình trạng thuế',
    'household.partSpan': '{from} – {to}',
    'household.otherBooks': 'Các sổ khác của tình trạng này, cho những ngày này (trên trang Sổ kế toán):',
    'household.bookNote.VN-S1a-HKD': 'Mỗi ngày bán tại quầy là một dòng, mỗi chứng từ khác (hóa đơn ngoài quầy, bút toán) là một dòng. Hàng bán bị trả lại làm giảm doanh thu.',
    'household.bookNote.VN-S2a-HKD': 'Doanh thu theo nhóm ngành nghề bạn chọn cho từng ngành nghề, với thuế GTGT và TNCN cho những ngày của sổ (bản xem trước). Ngành nghề chưa có nhóm nằm dưới tên riêng của nó, không có số thuế; doanh thu không có mặt hàng, hoặc mặt hàng chưa có ngành nghề, nằm ở “(chưa phân ngành nghề)”.',
    'household.bookNote.VN-S2b-HKD': 'Doanh thu theo nhóm ngành nghề, như sổ S2a-HKD, mỗi nhóm chỉ có thuế GTGT: thuế TNCN tính trên thu nhập, ở sổ S2c-HKD (trang Sổ kế toán).',
    'household.technicalNote': 'Ghi chú về mẫu sổ',
    'household.notHouseholdOn': 'Ngày {date} công ty này chưa phải hộ kinh doanh (loại hình: {type}), nên không thể có tình trạng thuế hộ kinh doanh từ ngày đó. Hãy chọn một ngày mà công ty đã là hộ kinh doanh.',
    'household.notHouseholdUntil': 'Ngày {date} công ty này chưa là hộ kinh doanh (loại hình: {type}); công ty là hộ kinh doanh từ ngày {from}. Hãy chọn ngày {from} hoặc một ngày sau đó.',
    'household.notHousehold': 'Công ty này không phải hộ kinh doanh (loại hình: {type}), nên không có sổ thu chi hộ kinh doanh. Chủ doanh nghiệp đặt loại hình trong Cài đặt, ở thẻ loại hình tổ chức.',
    'household.taxStatusRequired': 'Hãy chọn một tình trạng.',
    'household.taxStatusFrom': 'Áp dụng từ ngày',
    'household.taxStatusSave': 'Lưu tình trạng thuế',
    'household.taxStatusSaved': 'Đã lưu tình trạng thuế và ghi vào nhật ký thao tác.',
    'household.revenueLines': 'Doanh thu trong kỳ',
    'household.bookNeedsStatusOwner': 'Hãy chọn tình trạng thuế trước: tình trạng thuế quyết định hộ ghi sổ nào (S1a-HKD hoặc S2a-HKD). Trong lúc chờ, đây là các dòng doanh thu trong kỳ.',
    'household.bookNeedsStatusOther': 'Chưa có tình trạng thuế. Chủ hộ chọn, và tình trạng thuế quyết định hộ ghi sổ nào (S1a-HKD hoặc S2a-HKD). Đây là các dòng doanh thu trong kỳ.',
    'household.bookLater': 'Pacioli chưa có sổ cho tình trạng này ở đây: đây là các dòng doanh thu trong kỳ.',
    'household.statusChanged': 'Tình trạng thuế thay đổi ngày {day}: từ đó là {status}. Mỗi tình trạng có sổ riêng bên dưới, cho đúng những ngày của nó.',
    'householdTax.title': 'Thuế {quarter} (xem trước)',
    'householdTax.quarter': 'Quý',
    'householdTax.needsStatus': 'Hãy chọn tình trạng thuế trước, bằng nút Thay đổi ở trên: nó quyết định thuế nào được tính ở đây.',
    'householdTax.notSubject': 'Không thuộc diện nộp thuế GTGT, TNCN: quý này không phải nộp.',
    'householdTax.needsStatusOther': 'Chưa có tình trạng thuế: chủ hộ chọn trong Cài đặt, và nó quyết định thuế nào được tính ở đây.',
    'householdTax.nothingYet': 'Hạn nộp {date}. Chưa tính được gì: chưa ngành nghề nào có nhóm ngành nghề cho năm {year}.',
    'householdTax.unchanged': 'Không có thay đổi: nhóm ngành nghề vẫn như cũ. Không ghi gì vào nhật ký.',
    'householdTax.askedIgnored': 'Địa chỉ trang yêu cầu {quarter}, không hiển thị được; đây là quý đến hạn tiếp theo.',
    'householdTax.payBy': 'Hạn nộp {date}:',
    'householdTax.vat': 'Thuế GTGT',
    'householdTax.pit': 'Thuế TNCN',
    'householdTax.summaryWithout': '(chưa gồm {what})',
    'householdTax.soFar': 'tính đến {date}',
    'householdTax.noGroupOwner': '{lines} chưa có nhóm ngành nghề cho năm {year}, nên thuế của chúng chưa có trong số liệu. Nhóm được chọn riêng cho từng năm: hãy chọn nhóm cho từng ngành nghề.',
    'householdTax.noGroupOther': '{lines} chưa có nhóm ngành nghề cho năm {year}, nên thuế của chúng chưa có trong số liệu. Chủ hộ chọn nhóm cho từng năm trên trang này.',
    'householdTax.noLineOwner': 'Doanh thu {amount} có mặt hàng chưa có ngành nghề, nên thuế của nó chưa có trong số liệu. Hãy nhờ trợ lý gán ngành nghề cho các mặt hàng đó, rồi chọn nhóm ở đây.',
    'householdTax.noLineOther': 'Doanh thu {amount} có mặt hàng chưa có ngành nghề, nên thuế của nó chưa có trong số liệu.',
    'householdTax.col.group': 'Nhóm ngành nghề',
    'householdTax.col.revenue': 'Doanh thu (quý)',
    'householdTax.col.vat': 'Thuế GTGT',
    'householdTax.col.vatSpan': 'Thuế GTGT ({span})',
    'householdTax.col.pit': 'Thuế TNCN',
    'householdTax.col.pitProvisional': 'Thuế TNCN tạm nộp',
    'householdTax.col.pitProvisionalSpan': 'Thuế TNCN tạm nộp ({span})',
    'householdTax.mustSwitchChange': 'Đổi trạng thái ở Cài đặt',
    'householdTax.reductionOff': 'Giảm 30% thuế TNCN (Nghị định 398/2026)',
    'householdTax.reductionPayBack': 'Nộp lại số đã giảm 30% (Mẫu số 03)',
    'householdTax.reductionNet': 'Thuế TNCN sau khi giảm',
    'householdTax.reductionToPay': 'Thuế TNCN phải nộp',
    'householdTax.ratesBoth': 'GTGT {vat}% · TNCN {pit}%',
    'householdTax.ratesVat': 'GTGT {vat}%',
    'householdTax.noLineShort': 'doanh thu chưa có ngành nghề',
    'householdTax.vatOf': 'thuế GTGT của nhóm {group}',
    'householdTax.total': 'Tổng cộng',
    'householdTax.totalWithout': 'Tổng cộng, chưa gồm {what}',
    'householdTax.allowanceWent': 'Mức trừ 01 tỷ (thuế TNCN) đã trừ vào: {list}.',
    'householdTax.choose': 'Chọn nhóm ngành nghề',
    'householdTax.change': 'Đổi nhóm ngành nghề',
    'householdTax.saved': 'Đã lưu nhóm ngành nghề và ghi vào nhật ký thao tác.',
    'householdTax.formTitle': 'Nhóm ngành nghề năm {year}',
    'householdTax.lastYear': 'Đây là nhóm ngành nghề năm {last}. Hãy kiểm tra từng dòng: chưa tính thuế năm {year} cho đến khi bạn lưu.',
    'householdTax.covers': 'Mỗi nhóm gồm những gì',
    'householdTax.noLines': 'Chưa có ngành nghề: các mặt hàng chưa có. Trợ lý gán ngành nghề cho từng mặt hàng.',
    'householdTax.lineRevenue': 'Doanh thu năm nay đến nay: {amount}',
    'householdTax.chooseGroup': 'Chọn nhóm',
    'householdTax.formNoLine': 'Doanh thu chưa có ngành nghề: {amount}. Trợ lý gán ngành nghề cho các mặt hàng đó trước.',
    'householdTax.allowance': 'Mức trừ 01 tỷ đồng (thuế TNCN)',
    'householdTax.modeLowest': 'Thuế thấp nhất: trừ vào thuế suất TNCN cao nhất trước, theo doanh thu cả năm',
    'householdTax.modeOwn': 'Tự chọn số tiền',
    'householdTax.prefilled': 'Đã điền theo cách chia thuế thấp nhất hôm nay. Số đã lưu giữ nguyên khi doanh thu tăng.',
    'householdTax.amountFor': 'TNCN {pit}%, doanh thu {amount}',
    'householdTax.placed': 'Đã chia {placed} trên {limit}',
    'householdTax.amountBad': 'Số tiền là đồng chẵn, ví dụ 600.000.000.',
    'householdTax.overLimit': 'Tổng các số tiền vượt quá {limit}.',
    'householdTax.allowanceOne': 'Các nhóm của bạn có cùng một thuế suất TNCN, nên không cần chọn: mức trừ 01 tỷ (thuế TNCN) được trừ vào doanh thu theo thứ tự phát sinh.',
    'householdTax.save': 'Lưu nhóm ngành nghề',
    'householdTax.cancel': 'Hủy',
    'householdTax.cut.title': 'Doanh thu đã lập hóa đơn có giảm thuế GTGT, {period}',
    'householdTax.cut.intro': 'Với mỗi nhóm, nhập doanh thu mà hóa đơn có ghi số giảm thuế GTGT tạm thời (Nghị định 174/2025): số tiền trước khi giảm. Pacioli không kiểm tra hàng hóa, dịch vụ nào được giảm. Để trống nếu không hóa đơn nào của nhóm ghi số giảm.',
    'householdTax.cut.month': 'Tháng',
    'householdTax.cut.late': 'Hạn nộp tờ khai {period} là {date}. Số nhập bây giờ là để khai bổ sung: hãy xử lý hóa đơn trước (Nghị định 174/2025 Điều 1 khoản 5), và hỏi kế toán.',
    'householdTax.cut.row': 'Doanh thu {amount} · thuế GTGT {full}%, có giảm {after}%',
    'householdTax.cut.all': 'Toàn bộ',
    'householdTax.cut.allOf': 'Toàn bộ: {group}',
    'householdTax.cut.off': 'Số thuế được giảm theo các số này: {amount}',
    'householdTax.cut.enteredBy': '{who} đã nhập. Xóa số tiền để bỏ số đã nhập.',
    'householdTax.cut.before': 'Khi {period} bắt đầu, sổ chưa ghi hộ này thuộc diện chịu thuế GTGT. Hãy hỏi kế toán xem doanh thu từ trước khi thuộc diện đó có được giảm không.',
    'householdTax.cut.others': 'Nút Lưu chỉ lưu {period}. Số đã gõ cho {others} không được lưu cùng: hãy lưu riêng từng kỳ.',
    'householdTax.cut.save': 'Lưu số tiền',
    'householdTax.cut.saved': 'Đã lưu số tiền và ghi vào nhật ký thao tác.',
    'householdTax.cut.unchanged': 'Không có gì thay đổi: số tiền vẫn như cũ. Không ghi nhật ký.',
    'householdTax.cut.enter': 'Nhập doanh thu có giảm thuế GTGT',
    'householdTax.cut.change': 'Sửa doanh thu có giảm thuế GTGT',
    'householdTax.cut.rowOff': 'Giảm thuế GTGT (Nghị định 174/2025)',
    'householdTax.cut.rowNet': 'Thuế GTGT sau khi giảm',
    // issue 112 (task vn12): the income tax by each method, side by side.
    'nav.cooperativeRevenueTax': 'Thuế TNDN theo doanh thu của hợp tác xã',
    'nav.about.cooperativeRevenueTax': 'Xem trước thuế TNDN theo doanh thu chịu thuế của hợp tác xã.',
    'coopRevenue.title': 'Thuế TNDN theo doanh thu của hợp tác xã',
    'coopRevenue.intro': 'Bản xem trước theo Điều 12(5) Nghị định 320/2025. Chủ hợp tác xã cần xác nhận phương pháp và phân loại doanh thu theo hoạt động.',
    'coopRevenue.notCoop': 'Trang này dành cho hợp tác xã Việt Nam.',
    'coopRevenue.quarter': 'Quý',
    'coopRevenue.through': 'Số liệu đến {date}; quý chưa kết thúc.',
    'coopRevenue.askedIgnored': 'Trang không thể hiển thị {quarter}, nên hiển thị quý có số liệu.',
    'coopRevenue.method': 'Phương pháp của năm {year}',
    'coopRevenue.confirmed': 'Chủ hợp tác xã đã xác nhận phương pháp theo doanh thu cho năm này.',
    'coopRevenue.declined': 'Chủ hợp tác xã xác nhận phương pháp theo doanh thu không áp dụng cho năm này.',
    'coopRevenue.notConfirmed': 'Phương pháp theo doanh thu chưa được xác nhận cho năm này.',
    'coopRevenue.savedBy': 'Đã lưu ngày {date} bởi {name}.',
    'coopRevenue.ownerMustConfirm': 'Chủ hợp tác xã phải xác nhận phương pháp trước khi hiển thị số thuế TNDN.',
    'coopRevenue.ownerMustChange': 'Chỉ chủ hợp tác xã có thể xác nhận hoặc thay đổi lựa chọn hằng năm này.',
    'coopRevenue.confirmMethod': 'Xác nhận phương pháp và hoạt động cho năm {year}',
    'coopRevenue.changeMethod': 'Xem hoặc sửa lựa chọn cho năm {year}',
    'coopRevenue.result': 'Thuế TNDN theo doanh thu — xem trước',
    'coopRevenue.noFigure': 'Xác nhận phương pháp của năm trước khi Pacioli hiển thị số thuế TNDN.',
    'coopRevenue.noRevenue': 'Chưa ghi nhận doanh thu trong quý này.',
    'coopRevenue.preview': 'Chỉ là bản xem trước; chưa nộp tờ khai hoặc ghi sổ thuế.',
    'coopRevenue.incomplete': 'Tổng tạm tính chưa đầy đủ — không phải số tiền phải nộp.',
    'coopRevenue.excluded': 'Ngoài tổng tạm tính: {unsorted} chưa phân loại, {exempt} khai miễn thuế và {financial} trên tài khoản 515 chưa xác định.',
    'coopRevenue.reviewYear': 'Xem lựa chọn năm {year}',
    'coopRevenue.review': 'Xem khoản còn cần phân loại',
    'coopRevenue.formTitle': 'Phương pháp và hoạt động năm {year}',
    'coopRevenue.eligibleQuestion': 'Trong năm {year}, hợp tác xã có ghi được doanh thu nhưng không xác định được chi phí và thu nhập của các hoạt động này không?',
    'coopRevenue.chooseAnswer': 'Chọn câu trả lời',
    'coopRevenue.yes': 'Có, tôi xác nhận điều kiện của phương pháp cho năm này',
    'coopRevenue.no': 'Không, phương pháp này không áp dụng',
    'coopRevenue.answerRequired': 'Chọn Có hoặc Không trước khi lưu.',
    'coopRevenue.formIntro': 'Phân loại từng ngành nghề cho năm này. Hoạt động để trống không vào tổng tạm tính. Khoản khai miễn thuế cần lý do và căn cứ pháp lý.',
    'coopRevenue.kindHeading': 'Hoạt động',
    'coopRevenue.kind.services': 'Dịch vụ, gồm lãi đã xác định',
    'coopRevenue.kind.educationHealthArts': 'Dịch vụ giáo dục, y tế hoặc biểu diễn nghệ thuật',
    'coopRevenue.kind.goods': 'Sản xuất hoặc kinh doanh hàng hóa',
    'coopRevenue.kind.otherActivity': 'Hoạt động khác',
    'coopRevenue.rate': '{percent}%',
    'coopRevenue.toSort': 'Chưa phân loại',
    'coopRevenue.exemptClaim': 'Khai miễn thuế toàn bộ ngành nghề này trong năm',
    'coopRevenue.exemptReason': 'Vì sao được miễn thuế?',
    'coopRevenue.exemptBasis': 'Căn cứ pháp lý miễn thuế',
    'coopRevenue.exemptNeedsReason': 'Nêu lý do khai miễn thuế.',
    'coopRevenue.exemptNeedsBasis': 'Nêu căn cứ pháp lý miễn thuế.',
    'coopRevenue.needsItemLine': '{amount} chưa có ngành nghề trên mặt hàng. Hãy nhờ người ghi sổ bổ sung trước khi phân loại ở đây.',
    'coopRevenue.financialTitle': 'Tài khoản 515: xác định tiền lãi',
    'coopRevenue.financialIntro': 'Chỉ chọn chứng từ là lãi tiền gửi hoặc tiền cho vay. Thu nhập 515 khác vẫn cần phân loại.',
    'coopRevenue.isInterest': 'Chứng từ này là tiền lãi',
    'coopRevenue.saveReason': 'Lý do của lựa chọn cho năm này',
    'coopRevenue.reasonRequired': 'Nêu lý do trước khi lưu.',
    'coopRevenue.save': 'Lưu lựa chọn hằng năm',
    'coopRevenue.cancel': 'Hủy',
    'coopRevenue.saved': 'Đã lưu. Bản xem trước đã được cập nhật.',
    'coopRevenue.savedRemaining': 'Đã lưu và cập nhật bản xem trước; còn {count} khoản cần xử lý.',
    'coopRevenue.activities': 'Hoạt động chịu thuế sau khi xác nhận năm',
    'coopRevenue.revenue': 'Doanh thu chịu thuế',
    'coopRevenue.cit': 'Thuế TNDN xem trước',
    'coopRevenue.leftOut': 'Những khoản chưa tính',
    'coopRevenue.noneLeftOut': 'Không có doanh thu nào bị loại khỏi các lựa chọn hiện tại.',
    'coopRevenue.noLine': 'Chưa có ngành nghề',
    'coopRevenue.unknownYear': 'Chưa rõ năm bán hàng',
    'coopRevenue.needsSale': 'Thiếu giao dịch bán gốc trong sổ; hãy nhờ người ghi sổ tìm lại.',
    'coopRevenue.needsItem': 'Mặt hàng cần có ngành nghề trước khi phân loại doanh thu này.',
    'coopRevenue.needsKind': 'Chọn hoạt động cho năm bán hàng {year}.',
    'coopRevenue.sortYear': 'Phân loại năm {year}',
    'coopRevenue.exemptBecause': 'Khai miễn thuế: {reason}. Căn cứ: {basis}.',
    'coopRevenue.financialUnsorted': 'Thu nhập 515 chưa được xác định là tiền lãi.',
    'coopRevenue.unresolvedCounts': '{financial} chứng từ 515 chưa xác định và {returns} khoản trả lại của năm trước được giữ ngoài tổng tạm tính.',
    'coopRevenue.returnWithheld': 'Khoản trả lại của hóa đơn {sale} năm {year} được giữ ngoài tổng thuế TNDN tạm tính.',
    'coopRevenue.returnWithheldUnknownYear': 'Khoản trả lại của hóa đơn {sale} được giữ ngoài tổng thuế TNDN tạm tính.',
    'coopRevenue.returnReason.saleMissing': 'Không tìm thấy hóa đơn bán gốc trong sổ.',
    'coopRevenue.returnReason.beforeMethod': 'Năm bán hàng trước thời điểm áp dụng phương pháp theo doanh thu này.',
    'coopRevenue.returnReason.methodMissing': 'Năm bán hàng chưa có xác nhận đủ điều kiện theo phương pháp doanh thu.',
    'coopRevenue.returnReason.profitMethod': 'Năm bán hàng không được xác nhận áp dụng phương pháp doanh thu.',
    'coopRevenue.identifyInterest': 'Xác định tiền lãi',
    'coopRevenue.profitLink': '03/TNDN: bản xem trước so sánh theo lợi nhuận',
    'coopRevenue.profitDestination': 'Bản xem trước so sánh theo lợi nhuận. Số liệu 03/TNDN không phải khoản phải nộp thêm và không phải tờ khai cho lựa chọn tính theo doanh thu của hợp tác xã.',
    'coopRevenue.profitSheetTitle': '03/TNDN — chỉ để so sánh phương pháp theo lợi nhuận',
    'coopRevenue.profitFormTitle': 'Thông tin phương pháp theo lợi nhuận để so sánh',
    'coopRevenue.profitSaveShow': 'Lưu và xem bản so sánh theo lợi nhuận',
    'coopRevenue.profitShow': 'Xem bản so sánh theo lợi nhuận',
    'coopRevenue.profitSheetHelp': 'Các chỉ tiêu chính thức bên dưới được trình bày để so sánh phương pháp theo lợi nhuận. Đây không phải hướng dẫn nộp tờ khai hay nộp thuế cho hợp tác xã đã chọn phương pháp theo doanh thu.',
    'coopRevenue.profitStatusChecking': 'Đang kiểm tra phương pháp thuế đã lưu của hợp tác xã trước khi hiển thị 03/TNDN.',
    'coopRevenue.profitStatusFailed': 'Không đọc được phương pháp thuế đã lưu. Bản xem trước 03/TNDN được ẩn cho đến khi kiểm tra thành công.',
    'coopRevenue.profitStatusRetry': 'Đọc lại phương pháp thuế',
    'coopRevenue.lawTitle': 'Vì sao có các tỷ lệ này?',
    'coopRevenue.law': 'Điều 12(5) Nghị định 320/2025: dịch vụ và lãi đã xác định 5%; dịch vụ giáo dục, y tế, biểu diễn nghệ thuật 2%; hàng hóa 1%; hoạt động khác 2%. Doanh thu khai miễn theo Điều 4 nằm ngoài bản xem trước.',
    'coopRevenue.noFiling': 'Bản xem trước không nộp tờ khai, nộp thuế hay ghi sổ. Hãy xác nhận phương pháp, miễn thuế và tờ khai với kế toán thuế Việt Nam.',
    'revenueTax.title': 'Thuế trên doanh thu',
    'revenueTax.intro': 'Thuế GTGT và thuế TNDN tính trên doanh thu bán hàng, dành cho doanh nghiệp thuộc nhóm 1, 2 hoặc 3.',
    'revenueTax.quarter': 'Quý',
    'revenueTax.askedIgnored': 'Trang này không có số liệu {quarter}, nên hiển thị quý hiện tại.',
    'revenueTax.soFar': 'Tính đến {date}; quý chưa kết thúc.',
    'revenueTax.group': 'Nhóm {group}',
    'revenueTax.vat': 'Thuế GTGT',
    'revenueTax.cit': 'Thuế TNDN',
    'revenueTax.without': 'Chưa gồm {what}',
    'revenueTax.toSortShort': 'doanh thu chưa phân loại',
    'revenueTax.financialShort': 'doanh thu tài chính',
    'revenueTax.col.kind': 'Loại hoạt động',
    'revenueTax.col.revenue': 'Doanh thu',
    'revenueTax.rate': '{percent}%',
    'revenueTax.rates': 'GTGT {vat}% · TNDN {cit}%',
    'revenueTax.ratesNoVat': 'GTGT: chưa có số · TNDN {cit}%',
    'revenueTax.total': 'Tổng cộng',
    'revenueTax.notInFigure': 'chưa tính',
    'revenueTax.noLine': 'Mặt hàng chưa có ngành nghề',
    'revenueTax.needsLine': 'Hãy nhờ trợ lý gán ngành nghề cho các mặt hàng này.',
    'revenueTax.needsKind': 'Chưa chọn loại hoạt động.',
    'revenueTax.saleYear': '{line}, trả lại của lần bán năm {year}',
    'revenueTax.saleGone': '{line}, trả lại của lần bán không có trong sổ',
    'revenueTax.needsSale': 'Tỷ lệ theo lần bán, hiện chưa biết. Hãy hỏi kế toán.',
    'revenueTax.noRevenue': 'Không có doanh thu trong thời gian này.',
    'revenueTax.notMicro': 'Trang này dành cho doanh nghiệp siêu nhỏ (Thông tư 58/2026).',
    'revenueTax.law': 'Căn cứ của các tỷ lệ',
    'revenueTax.choose': 'Chọn loại hoạt động năm {year}',
    'revenueTax.change': 'Đổi loại hoạt động năm {year}',
    'revenueTax.formTitle': 'Loại hoạt động năm {year}',
    'revenueTax.formIntro': 'Mỗi loại có tỷ lệ riêng. Lựa chọn của bạn thay đổi số thuế tính cho cả năm, kể cả các quý trước.',
    'revenueTax.covers': 'Mỗi loại gồm những gì',
    'revenueTax.chooseKind': 'Chọn loại',
    'revenueTax.lastYear': 'Đây là loại hoạt động năm {last}. Hãy kiểm tra từng dòng: chưa tính thuế năm {year} cho đến khi bạn lưu.',
    'revenueTax.lineRevenue': 'Doanh thu năm {year}: {amount}',
    'revenueTax.noLines': 'Chưa có ngành nghề: các mặt hàng chưa có. Hãy nhờ trợ lý gán ngành nghề cho từng mặt hàng.',
    'revenueTax.formNoLine': 'Doanh thu chưa có ngành nghề: {amount}. Trợ lý gán ngành nghề cho các mặt hàng đó trước.',
    'revenueTax.mustChoose': 'Trước hết hãy chọn loại hoạt động cho từng ngành nghề. Sau đó mới tính được thuế.',
    'revenueTax.ownerChooses': 'Chủ doanh nghiệp chọn loại hoạt động. Chưa tính được thuế cho đến khi chọn.',
    'revenueTax.allEmpty': 'Hãy chọn loại cho ít nhất một ngành nghề.',
    'revenueTax.savedPart.other': 'Đã lưu và ghi vào nhật ký thao tác. Còn {count} ngành nghề chưa có loại, nên doanh thu của các ngành nghề đó chưa nằm trong số thuế bên dưới.',
    'revenueTax.noFigure': 'chưa có số',
    'revenueTax.save': 'Lưu loại hoạt động',
    'revenueTax.saved': 'Đã lưu và ghi vào nhật ký thao tác. Số liệu bên dưới đã theo lựa chọn của bạn.',
    'revenueTax.unchanged': 'Không có gì thay đổi: các loại này đã được lưu.',
    'revenueTax.fromVat': 'Xem thuế GTGT tính trên doanh thu',
    'methods.title': 'Hai cách tính thuế thu nhập cá nhân',
    'methods.intro': 'Tính từ sổ sách của bạn, đặt cạnh nhau. Pacioli không khuyên chọn cách nào. Đây là bản xem trước: không thay đổi và không nộp gì.',
    'methods.year': 'Năm',
    'methods.yearSoFar': '{year} đến nay',
    'methods.noRates': 'Pacioli chưa có thuế suất đã xác nhận cho năm nay nên không hiện số thuế.',
    'methods.revenueYear': 'Doanh thu năm {year}: {amount}.',
    'methods.revenueSoFar': 'Doanh thu năm {year} đến ngày {date}: {amount}.',
    'methods.vat': 'Thuế GTGT như nhau theo cả hai cách: {amount}.',
    'methods.vatNone': 'Thuế GTGT như nhau theo cả hai cách, nhưng có phần chưa tính được.',
    'methods.under': 'Doanh thu năm {year} từ 1 tỷ đồng trở xuống nên không phải nộp thuế thu nhập cá nhân theo cả hai cách.',
    'methods.underSoFar': 'Doanh thu năm {year} đến nay từ 1 tỷ đồng trở xuống nên chưa phải nộp thuế thu nhập cá nhân theo cả hai cách. Khi doanh thu trong năm vượt 1 tỷ đồng thì sẽ khác.',
    'methods.unconfirmed': 'Có một điểm của luật chưa được xác nhận: khi nộp thuế trên thu nhập có được trừ thêm 1 tỷ đồng hay không. Theo cách Pacioli đọc Nghị định và tờ khai thì không được trừ. Điều này có thể làm thay đổi cách nào nộp ít hơn, và cách tính trên thu nhập phải giữ 2 năm. Hãy hỏi kế toán hoặc cơ quan thuế trước khi chọn.',
    'methods.onRevenue': 'Thuế trên doanh thu',
    'methods.onIncome': 'Thuế trên thu nhập',
    'methods.holds': 'Đã chọn thì phải giữ {years} năm liên tục',
    'methods.notOpen': 'Năm {year} không được chọn cách này: doanh thu trên {limit}',
    'methods.lockedHead': 'Được chọn lại từ ngày {date}',
    'methods.unsureHead': 'Chưa xác nhận năm {year} có được chọn cách này hay không',
    'methods.resultReduced': 'Thuế thu nhập cá nhân sau khi giảm 30%',
    'methods.result': 'Thuế thu nhập cá nhân',
    'methods.if.noAllowance': 'nếu không được trừ 1 tỷ đồng',
    'methods.if.allowance': 'nếu được trừ 1 tỷ đồng',
    'methods.ifHead.noAllowance': 'Nếu không được trừ 1 tỷ đồng',
    'methods.ifHead.allowance': 'Nếu được trừ 1 tỷ đồng',
    'methods.noGroup': 'Chưa có số: {lines} chưa có nhóm ngành nên chưa biết tỷ lệ.',
    'methods.noLine': 'Chưa có số: {amount} doanh thu có mặt hàng chưa ghi ngành nghề nên chưa biết tỷ lệ.',
    'methods.toGroups': 'Chọn nhóm ngành',
    'methods.noCosts': 'Chưa có số: sổ sách không có chi phí nào trong năm {year} nên thuế sẽ tính trên toàn bộ doanh thu.',
    'methods.noCostsSoFar': 'Chưa có số: sổ sách chưa có chi phí nào trong năm {year} nên thuế sẽ tính trên toàn bộ doanh thu.',
    'methods.revenue': 'Doanh thu',
    'methods.taxFree': 'Mức không chịu thuế',
    'methods.taxed': 'Phần tính thuế',
    'methods.loss': 'Âm nên không tính thuế',
    'methods.groupTax': 'Thuế: {group}, {percent}%',
    'methods.incomeTax': 'Thuế suất {percent}%',
    'methods.taxBefore': 'Thuế thu nhập cá nhân',
    'methods.reduction': 'Giảm 30%',
    'methods.costs': 'Chi phí trong sổ sách',
    'methods.costsNeed': 'Mỗi khoản chi phí phải có hóa đơn hoặc chứng từ. Pacioli không kiểm tra được điều này.',
    'methods.costsMonths': 'Không có chi phí trong: {months}. Nếu còn thiếu chi phí thì số thuế ở đây cao hơn thực tế.',
    'methods.costsOutside': 'Còn {amount} không thuộc các khoản chi phí được trừ nên không tính vào đây.',
    'methods.revenueNeeds': 'Cần nhóm ngành cho từng loại hàng bán, dịch vụ. Chi phí không làm thay đổi số thuế.',
    'methods.choice.title': 'Chọn cho năm {year}',
    'methods.choice.choice': 'Năm {year} bạn được chọn một trong hai cách.',
    'methods.choice.choiceSoFar': 'Theo doanh thu năm {before} đến nay là {revenue}, năm {year} bạn được chọn một trong hai cách. Nếu cả năm {before} vượt 3 tỷ đồng thì sẽ khác.',
    'methods.choice.unsure': 'Năm {year} bạn được chọn thuế trên thu nhập. Chưa xác nhận có còn được chọn thuế trên doanh thu hay không: doanh thu năm {before} là {revenue}, và Pacioli chưa đọc được văn bản luật đã ký cho mức doanh thu từ 3 đến 10 tỷ đồng. Hãy hỏi kế toán.',
    'methods.choice.unsureSoFar': 'Năm {year} bạn được chọn thuế trên thu nhập. Chưa xác nhận có còn được chọn thuế trên doanh thu hay không: doanh thu năm {before} đến nay là {revenue}, và Pacioli chưa đọc được văn bản luật đã ký cho mức doanh thu từ 3 đến 10 tỷ đồng. Nếu cả năm {before} vượt 10 tỷ đồng thì chỉ được nộp thuế trên thu nhập. Hãy hỏi kế toán.',
    'methods.choice.incomeOnly': 'Năm {year} bạn chỉ được nộp thuế trên thu nhập: doanh thu năm {before} là {revenue}, trên {limit}.',
    'methods.choice.incomeOnlySoFar': 'Năm {year} bạn chỉ được nộp thuế trên thu nhập: doanh thu năm {before} đến nay là {revenue}, trên {limit}.',
    'methods.choice.locked': 'Bạn đang nộp thuế trên thu nhập và phải giữ cách này 2 năm liên tục. Bạn được chọn lại từ ngày {date}.',
    'methods.choice.notInTable': 'Pacioli chưa có quy định đã xác nhận cho năm {year}.',
    'methods.choice.how': 'Tờ khai thuế đầu tiên của năm {year}, hạn nộp {date}, có ô để đánh dấu cách bạn chọn. Hãy hỏi cơ quan thuế xem có cần báo trước đó hay không.',
    'methods.choice.made': 'Việc chọn cho năm {year} đã xong.',
    'methods.toSettings': 'Đến tình trạng thuế trong Cài đặt',
    'methods.link': 'So sánh hai cách tính thuế thu nhập cá nhân',
    // issue 138 (task vn9): the owner's money on the Household page.
    'ownerMoney.title': 'Tiền của chủ hộ năm {year}',
    'ownerMoney.soFar': 'Tính đến {day}.',
    'ownerMoney.putIn': 'Chủ hộ góp vào',
    'ownerMoney.takenOut': 'Chủ hộ rút ra',
    'ownerMoney.kind.takenOut': 'Rút tiền',
    'ownerMoney.kind.personalSpending': 'Chi tiêu cá nhân, gia đình',
    'ownerMoney.kind.ownerPay': 'Tiền công của chủ hộ, thành viên hộ',
    'ownerMoney.kind.unstated': 'Chưa ghi để làm gì',
    'ownerMoney.notCost': 'Các khoản này không tính vào chi phí hay doanh thu kinh doanh.',
    'ownerMoney.none': 'Năm {year} chưa ghi nhận khoản nào chủ hộ góp vào hoặc rút ra.',
    'ownerMoney.askOwner': 'Đây có phải tiền riêng của bạn không?',
    'ownerMoney.askOther': 'Đây có phải tiền riêng của chủ hộ không?',
    'ownerMoney.unanswered': 'Chưa trả lời: {count}',
    'ownerMoney.costsIntro': 'Đang ghi vào chi phí kinh doanh. Theo diễn giải, có thể đây là tiền riêng của chủ hộ.',
    'ownerMoney.salesIntro': 'Đang ghi vào doanh thu hoặc thu nhập khác. Theo diễn giải, có thể đây là tiền chủ hộ góp vào.',
    'ownerMoney.mine': 'Của tôi',
    'ownerMoney.owners': 'Của chủ hộ',
    'ownerMoney.business': 'Của việc kinh doanh',
    'ownerMoney.answerLabel': '{answer}: {entry}, {amount}',
    'ownerMoney.isOwners': 'Đã trả lời: tiền của chủ hộ ({by}). Khoản này vẫn tính theo sổ cho đến khi agent sửa và phần sửa được duyệt.',
    'ownerMoney.isBusiness': 'Đã trả lời: của việc kinh doanh ({by}). Giữ nguyên như đã ghi.',
    'ownerMoney.undo': 'Hoàn tác',
    'ownerMoney.undoLabel': 'Hoàn tác câu trả lời: {entry}',
    'ownerMoney.correctionWaiting': 'Phần sửa đang chờ duyệt.',
    'ownerMoney.correctionApproved': 'Phần sửa đã được duyệt. Agent sẽ thực hiện tiếp.',
    'ownerMoney.correctionOpen': 'Mở yêu cầu',
    'ownerMoney.showAll': 'Xem tất cả ({count})',
    'ownerMoney.taxIfAll': 'Thuế TNCN năm {year} theo sổ hiện tại là {now}. Nếu cả {count} khoản đều là tiền của chủ hộ thì là {then}. Con số này tính chung cho tất cả, không phải số thuế phải nộp.',
    'ownerMoney.taxIfThis': 'Thuế TNCN năm {year} theo sổ hiện tại là {now}. Nếu khoản này là tiền của chủ hộ thì là {then}. Đây không phải số thuế phải nộp.',
    'ownerMoney.sameIfAll': 'Thuế TNCN năm {year} vẫn là {now}, kể cả khi cả {count} khoản đều là tiền của chủ hộ.',
    'ownerMoney.sameIfThis': 'Thuế TNCN năm {year} vẫn là {now}, kể cả khi khoản này là tiền của chủ hộ.',
    'ownerMoney.effectNone': 'Chưa tính ảnh hưởng đến thuế TNCN: chỉ tính khi hộ nộp thuế theo thu nhập tính thuế, trong năm Pacioli có bảng thuế suất.',
    'ownerMoney.answered': 'Đã trả lời: của việc kinh doanh ({count})',
    'ownerMoney.notSaved': 'Câu trả lời chưa được lưu. {why}',
    'ownerMoney.notRead': 'Đã lưu, nhưng chưa cập nhật được trang. {why}',
    'ownerMoney.said': 'Đã lưu câu trả lời. {entry}: {answer}.',
    'ownerMoney.saidUndone': 'Đã hoàn tác câu trả lời: {entry}.',
    'ownerMoney.reason': 'Trả lời trên trang Hộ kinh doanh',
    'ownerMoney.fromReturn': 'Xem các khoản này',
    'householdReturns.title': 'Tờ khai thuế năm {year} (xem trước)',
    'householdReturns.year': 'Năm',
    'householdReturns.askedIgnored': '“{asked}” không có tờ khai ở đây, nên hiển thị tờ khai đến hạn tiếp theo.',
    'householdReturns.noEarlyReturn': 'Các kỳ trước {period} không có tờ khai riêng: tờ khai {period} tính từ ngày 1 tháng 1.',
    'householdReturns.dueBy': 'hạn nộp {date}',
    'householdReturns.next': 'Tiếp theo',
    'householdReturns.bankMissing': 'Tài khoản chưa có thông tin: {n}',
    'householdReturns.bankNoneShort': 'Hệ thống tài khoản chưa có tài khoản ngân hàng.',
    'householdReturns.kindBank': 'Tài khoản ngân hàng',
    'householdReturns.kindWallet': 'Ví điện tử',
    'householdReturns.setBy': '{who} nhập, {when}',
    'householdReturns.bank.account': 'Tài khoản (sổ)',
    'householdReturns.bank.number': 'Số tài khoản',
    'householdReturns.bank.holder': 'Chủ tài khoản',
    'householdReturns.bank.institution': 'Ngân hàng hoặc ví điện tử',
    'householdReturns.bank.status': 'Trạng thái',
    'householdReturns.bank.noDetailsOwner': 'Chưa có thông tin: nhờ trợ lý ghi số tài khoản, chủ tài khoản và ngân hàng.',
    'householdReturns.bank.noDetails': 'Chưa có thông tin.',
    'householdReturns.taxpayer': 'Người nộp thuế',
    'householdReturns.taxCode': 'Mã số thuế',
    'householdReturns.notSet': 'Chưa nhập',
    'householdReturns.setInSettings': 'Nhập trong Cài đặt',
    'householdReturns.pitMethod': 'Thuế TNCN tính trên',
    'householdReturns.pitOnRevenue': 'doanh thu (theo tỷ lệ %)',
    'householdReturns.pitOnIncome': 'thu nhập tính thuế (không tính ở đây)',
    'householdReturns.due': 'Hạn nộp',
    'householdReturns.tieRevenue': 'Số liệu không khớp với sổ: các dòng cộng lại là {rows}, nhưng doanh thu là {revenue}. Vẫn hiển thị như đã tính.',
    'householdReturns.tiePit': 'Dòng {row}: thuế TNCN {shown}, nhưng ([15] − [16]) × {percent}% là {worked}.',
    'householdReturns.givenBackTitle': 'Đã giảm lại trên tờ khai 01/CNKD {period}',
    'householdReturns.toGroups': 'Chọn nhóm ngành nghề ở thẻ thuế',
    'householdReturns.toVatCut': 'Sửa số tiền ở thẻ thuế',
    'householdReturns.col.group': 'Nhóm ngành nghề',
    'householdReturns.col.tknRevenue': '(2) Doanh thu',
    'householdReturns.zeros': '{codes}: bằng 0 ở mọi dòng (toàn bộ doanh thu chịu thuế theo tỷ lệ của nhóm).',
    'householdReturns.vat': 'Thuế GTGT',
    'householdReturns.pit': 'Thuế TNCN',
    'householdReturns.notCovered': 'Những gì Pacioli không tính',
    'householdReturns.reductionTitle': 'Giảm 30% thuế TNCN (Nghị định 398/2026, Mẫu số 01)',
    'householdReturns.payBackTitle': 'Nộp lại số đã giảm 30% (Nghị định 398/2026, Mẫu số 03)',
    'householdReturns.reductionAmount': 'Số được giảm',
    'householdReturns.payBack': 'Số nộp lại',
    'householdReturns.pitAfter': 'Thuế TNCN phải nộp',
    'householdReturns.cutTitle': 'Giảm thuế GTGT (Nghị định 174/2025, mẫu 01): bản xem trước, không phải tờ khai',
    'householdReturns.cutList': 'Mẫu này nộp kèm tờ khai và yêu cầu ghi tên từng hàng hóa, dịch vụ. Pacioli chỉ biết nhóm ngành nghề, nên bạn tự liệt kê từng loại.',
    'householdReturns.cutRevenue': '(3) Doanh thu',
    'householdReturns.cutPercent': '(4) Tỷ lệ % GTGT',
    'householdReturns.cutAfter': '(5) Tỷ lệ % sau giảm',
    'householdReturns.cutAmount': '(6) Thuế GTGT được giảm',
    'householdReturns.cutTotal': 'Tổng cộng [07], [08]',
    'householdReturns.qtt.line': 'Mã chỉ tiêu',
    'householdReturns.qtt.amount': 'Số tiền (đồng)',
    'householdReturns.qtt.reductionTitle': 'Giảm 30% số thuế [13] (Nghị định 398/2026)',
    'householdReturns.qtt.stillDue': 'Còn phải nộp sau khi giảm',
    'householdReturns.qtt.overpaid': 'Đã nộp thừa',
    'householdReturns.qtt.sectionB': 'B. Hàng tồn kho trong năm ({n} mặt hàng)',
    'householdReturns.qtt.noStock': 'Không có hàng tồn kho trong năm.',
    'householdReturns.qtt.noStockLedger': 'Sổ kho không có mặt hàng nào, nhưng các tài khoản hàng tồn kho có số dư {amount} ngày {date}: hàng ghi bằng bút toán không được liệt kê.',
    'householdReturns.qtt.bTotal': 'Tổng cộng',
    'householdReturns.qtt.tieRevenue': '[09] {shown} không khớp với doanh thu năm trên sổ, {worked}.',
    'householdReturns.qtt.tieLine4': '[13] {shown} không khớp với dòng 4 sổ S2c-HKD, {worked}.',
    'householdReturns.qtt.tieNoLine4': '[13] {shown}, nhưng sổ S2c-HKD không có dòng 4 cho năm.',
    'householdReturns.qtt.tieStock': 'Mục B: tồn đầu + nhập − xuất = {shown}, nhưng tồn cuối là {worked}.',
    'householdReturns.qtt.tieBook': 'Sổ S2c-HKD chưa khớp với sổ cái: mở sổ để xem chỗ lệch.',
    'citQuarters.show': 'Xem các quý',
    'citQuarters.estimate': 'Thuế TNDN ước tính của năm',
    'citQuarters.estimateHelp': 'Không bắt buộc, tính bằng đồng. Sổ sách không biết số này: khi có nó (hoặc số thuế quyết toán), các quý được so với 80% của nó.',
    'citQuarters.finalised': 'Thuế TNDN của năm theo quyết toán',
    'citQuarters.finalisedHelp': 'Số thuế của năm theo 03/TNDN, chỉ tiêu [E] (Báo cáo → Quyết toán TNDN): mức 80% sẽ so với số này. Để trống cho đến khi tờ khai là số cuối cùng.',
    'citQuarters.priorYearField': 'Thuế năm trước hạch toán trong quý 1',
    'citQuarters.priorYearHelp': 'Số thuế quyết toán còn thiếu của năm trước, hạch toán vào 3334 trong quý 1: không phải thuế tạm nộp của năm nay. Số đã lưu trên trang tờ khai quyết toán thuế TNDN được điền sẵn ở đây. Để trống nếu không có, hoặc nhập 0 để không tính trong lần xem này.',
    'citQuarters.problem.year': 'Chọn một năm từ 2026.',
    'citQuarters.problem.amount': 'Một số tiền bằng đồng, từ 0 trở lên.',
    'citQuarters.problem.priorAboveQ1': 'Lớn hơn số trích lập trên 3334 trong quý 1: thuế năm trước là một phần của số trích lập quý 1.',
    'citQuarters.problem.savedPriorAboveQ1': 'Số đã lưu trên trang tờ khai quyết toán thuế TNDN lớn hơn số trích lập trên 3334 trong quý 1. Hãy sửa ở trang đó, hoặc nhập số khác ở đây (0 nếu không có) cho lần xem này.',
    'citQuarters.problem.savedPriorAboveQ1NotOwner': 'Số chủ doanh nghiệp đã lưu trên trang tờ khai quyết toán thuế TNDN lớn hơn số trích lập trên 3334 trong quý 1. Hãy nhập số khác ở đây (0 nếu không có) cho lần xem này.',
    'citQuarters.refused.notVietnam': 'Dành cho công ty tại Việt Nam ghi sổ bằng VND.',
    'citQuarters.heading': 'Thuế thu nhập doanh nghiệp tạm nộp, {year}',
    'citQuarters.what': 'Số mỗi quý trích lập trên 3334 và số đã nộp, bằng {currency}. Không có tờ khai quý: thuế tạm nộp theo quý và quyết toán theo năm.',
    'citQuarters.deadline': 'Các quý kết thúc trước tháng 7/2026 không có hạn ở đây: Pacioli chưa đọc quy định áp dụng cho các quý đó. Hãy hỏi kế toán.',
    'citQuarters.col.quarter': 'Quý',
    'citQuarters.col.setAside': 'Trích lập',
    'citQuarters.col.paid': 'Đã nộp',
    'citQuarters.col.unpaid': 'Chưa nộp',
    'citQuarters.ofWhichPriorYear': 'trong đó của năm trước: {amount}',
    'citQuarters.ofWhichAfter': 'trong đó sau 31/12: {amount}',
    'citQuarters.opening': 'Còn phải nộp ngày 1/1, từ năm trước: {amount}; nộp trước: {paid}.',
    'citQuarters.priorYear': 'Thuế năm trước hạch toán trong quý 1: {amount}; đã nộp {paid}, chưa nộp {unpaid}. Không tính vào 80%.',
    'citQuarters.perQuarter': 'Không có tỷ lệ cố định cho từng quý: số của mỗi quý theo kết quả của quý (Thông tư 89/2026 Điều 21.3(b)).',
    'citQuarters.yearTitle': 'Cả năm',
    'citQuarters.setAside': 'Trích lập trong năm',
    'citQuarters.paid': 'Đã nộp cho năm',
    'citQuarters.ahead': 'Nộp trước',
    'citQuarters.percent': '{percent}%',
    'citQuarters.ofEstimate': '{percent} số ước tính',
    'citQuarters.ofFinalised': '{percent} số quyết toán',
    'citQuarters.shareOfEstimate': 'Cần: {percent}% số ước tính, {amount}',
    'citQuarters.shareOfFinalised': 'Cần: {percent}% số quyết toán, {amount}',
    'citQuarters.meets': 'Đạt',
    'citQuarters.short': 'Chưa đạt',
    'citQuarters.shareWhy': 'Tổng số đã tạm nộp của bốn quý phải đạt 80% số thuế quyết toán năm vào ngày cuối cùng của thời hạn tạm nộp quý 4. Phần còn thiếu bị tính tiền chậm nộp từ ngày tiếp theo cho đến khi nộp (Nghị định 252/2026 Điều 24 khoản 3). Trước khi quyết toán, mức này được so với số ước tính.',
    'citQuarters.notMeasured': 'Chưa đo mức 80%: nhập thuế TNDN ước tính của năm, hoặc số thuế quyết toán, để kiểm tra.',
    'citQuarters.priorYearCaveat': 'Số trích lập quý 1 có thể gồm thuế của năm trước (số quyết toán còn thiếu thường hạch toán trong quý 1). Đó không phải thuế tạm nộp năm nay, và khoản nộp cho nó sẽ được tính vào 80% của năm nay ở đây. Nếu có, hãy nhập ở trên.',
    'citQuarters.ledgerTitle': 'Đối chiếu sổ cái ({account})',
    'citQuarters.ledgerCheck': 'Đầu kỳ {opening} + trích lập {setAside} − đã nộp trong năm {paid} = cuối kỳ {closing}.',
    'citQuarters.ledger.entriesTitle': 'Trích lập',
    'citQuarters.ledger.paymentsTitle': 'Nộp thuế',
    'citQuarters.ledger.differencesTitle': 'Không phải trích lập cũng không phải nộp thuế (loại ra)',
    'citQuarters.ledger.setAside': 'Quý {quarter}, {date}: {amount}',
    'citQuarters.ledger.reduced': 'Quý {quarter}, {date}: giảm {amount}',
    'citQuarters.ledger.paid': 'nộp {date}: {amount} ({settles})',
    'citQuarters.ledger.paidAfter': 'nộp {date}, sau 31/12: {amount} ({settles})',
    'citQuarters.ledger.difference': '{date}: {amount}',
    'citQuarters.settles.opening': 'đầu kỳ',
    'citQuarters.settles.priorYearInQ1': 'năm trước',
    'citQuarters.settles.Q1': 'Quý 1',
    'citQuarters.settles.Q2': 'Quý 2',
    'citQuarters.settles.Q3': 'Quý 3',
    'citQuarters.settles.Q4': 'Quý 4',
    'citQuarters.settles.ahead': 'nộp trước',
    'citQuarters.settles.restOfYear': 'phần còn lại của năm',
    'citQuarters.settles.notThisYear': 'không thuộc năm nay',
    'citQuarters.finalisation': 'Quyết toán năm, 03/TNDN, có trang riêng:',
    'citQuarters.issue.shortEstimate': 'Đã nộp đến ngày {date}: {paid}. Số này dưới 80% số thuế ước tính ({required}), thiếu {shortfall}. Quy định áp dụng cho số thuế quyết toán.',
    'citQuarters.issue.shortFinalised': 'Đã nộp đến ngày {date}: {paid}. Số này dưới 80% số thuế quyết toán ({required}), thiếu {shortfall}.',
    'citQuarters.issue.openEstimate': 'Đã nộp đến nay: {paid}. Để đạt 80% số thuế ước tính ({required}), cần nộp thêm {shortfall} chậm nhất ngày {date}. Quy định áp dụng cho số thuế quyết toán.',
    'citQuarters.issue.openFinalised': 'Đã nộp đến nay: {paid}. Để đạt 80% số thuế quyết toán ({required}), cần nộp thêm {shortfall} chậm nhất ngày {date}.',
    'citQuarters.issue.paidSince': 'Đã nộp sau ngày đó: {late}. Còn thiếu: {still}.',
    'citQuarters.issue.paidAll': 'Đã nộp sau ngày đó: {late}. Không còn thiếu; có thể đã phát sinh tiền chậm nộp cho đến ngày nộp.',
    'citQuarters.issue.paidSetAside': 'Đã nộp sau ngày đó cho số đã trích lập trong năm {year}: {late}.',
    'citQuarters.issue.otherPaid': 'Trong năm {next} còn nộp thêm {other} tiền thuế này. Nếu có phần nào là cho số thuế còn lại của năm {year}, hạch toán trong năm {next}, phần đó chưa được tính ở đây, nên chưa biết còn thiếu bao nhiêu. Để tính, hãy nhập số thuế đó là thuế của năm trước trên tờ khai quyết toán TNDN năm {next}.',
    'citQuarters.issue.interest': 'Phần thiếu bị tính tiền chậm nộp từ ngày tiếp theo cho đến khi nộp.',
    'citQuarters.reachedLate': 'Đạt muộn',
    'citQuarters.payBy': 'Nộp chậm nhất ngày {date}',
    'citQuarters.payHoliday': 'Nộp vào ngày làm việc đầu tiên sau 30/4 và 1/5/{year}',
    'taxDue.both': 'Hạn nộp tờ khai và nộp thuế (nếu có) đều là ngày {date}.',
    'taxDue.was': 'Hạn nộp tờ khai và nộp thuế (nếu có) là ngày {date}, nay đã qua.',
    'taxDue.holiday': 'Hạn nộp tờ khai và nộp thuế (nếu có) là ngày làm việc đầu tiên sau kỳ nghỉ lễ 30/4 và 1/5/{year}.',
    'taxDue.note': 'Hạn này đã tránh thứ Bảy và Chủ nhật. Nếu rơi vào Tết hoặc ngày lễ khác, hạn chuyển sang ngày làm việc liền sau.',
    'citQuarters.issue.CIT_Q1_MAY_INCLUDE_PRIOR_YEAR': 'Số trích lập quý 1 có thể gồm thuế năm trước: nếu có, hãy nhập ở trên để không tính vào 80%.',
    'citQuarters.issue.LEDGER_DIFFERS': 'Một số bút toán trên 3334 không phải trích lập cũng không phải nộp thuế: các quý loại chúng ra.',
    'citQuarters.issue.exemptionCheck': 'Sổ sách không có doanh thu hay kết quả kinh doanh nào của năm {prior}. Nếu công ty thành lập trong năm {year}, điểm c Điều 2 Nghị định 141/2026 xét theo doanh thu dự kiến: không quá 1 tỷ đồng trong năm thì được miễn thuế TNDN, trừ khi là công ty con hoặc công ty liên kết của doanh nghiệp không đủ điều kiện. Số thuế ở đây không thay đổi.',
    'citQuarters.issue.priorTt132': 'Năm {prior} thuộc năm tài chính bắt đầu trước ngày 1/7/2026, vẫn theo Thông tư 132. Pacioli không lập B02-DNSN cho năm đó, nên doanh thu năm {prior} không được đọc ở đây: hãy lấy từ báo cáo đã nộp của năm {prior} để xét miễn thuế cho năm {year} (không quá 1 tỷ đồng, Nghị định 141/2026). Không áp dụng miễn thuế nào.',
    'citQuarters.issue.mayBeExempt': 'Tổng doanh thu năm {prior} trên sổ sách là {total}, không quá 1 tỷ đồng: theo Điều 2 Nghị định 141/2026, thu nhập năm {year} của công ty có thể được miễn thuế TNDN, trừ khi là công ty con hoặc công ty liên kết của doanh nghiệp không đủ điều kiện (chỉ bạn biết điều này). Số thuế ở đây không thay đổi: hãy xác nhận với kế toán.',
    'citReturn.title': 'Tờ khai quyết toán thuế TNDN (03/TNDN)',
    'citReturn.period': 'Từ {from} đến {to}, đơn vị {currency}.',
    'citReturn.notOver': 'Năm chưa kết thúc: đây là số liệu sổ sách đến nay.',
    'citReturn.from.A1': 'Lấy từ chỉ tiêu {line} của {form} (lợi nhuận trước thuế).',
    'citReturn.from.G1': 'Số nộp thừa trên 3334 tại ngày 1 tháng 1.',
    'citReturn.b4.none': 'Chưa chọn tài khoản nào: 0. Đánh dấu ở trên các tài khoản chi phí không được trừ.',
    'citReturn.b4.cash': 'Các khoản mua từ 5 triệu đồng trở lên trả bằng tiền mặt có thể không được trừ (Nghị định 320/2025, Điều 9 khoản 1, được Nghị định 441/2026 sửa đổi). Pacioli nêu tên các khoản tìm thấy và không cộng vào đây; khoản mua chỉ ghi bằng bút toán thì Pacioli không tìm thấy. Hãy hỏi kế toán của bạn.',
    'citReturn.c2.fund': 'Phần thu nhập hình thành quỹ chung không chia được miễn thuế (Nghị định 320/2025, Điều 4 khoản 12). Pacioli không điền số này. Hãy hỏi kế toán của bạn.',
    'citReturn.b4.accounts': '(tài khoản {list})',
    'citReturn.b4.already': '{list} đã tính theo tài khoản trước: chỉ tính một lần vào [B4].',
    'citReturn.g2.window': 'Số nộp cho năm này từ {from} đến {to} (ghi chú 3 của mẫu).',
    'citReturn.g2.none': 'Không có khoản nộp nào cho năm này trong thời gian đó.',
    'citReturn.stated': 'Thuế suất bạn nhập',
    'citReturn.result.payable': 'Còn phải nộp cho năm {year}: {amount}',
    'citReturn.result.overpaid': 'Đã nộp thừa cho năm {year}: {amount}',
    'citReturn.result.settled': 'Năm {year} không còn phải nộp: đã nộp đủ thuế.',
    'citReturn.loss': 'Năm nay lỗ {amount}: không phải nộp thuế ([C4] bằng 0). Khoản lỗ được chuyển sang các năm sau theo phụ lục 03-2.',
    'citReturn.source': 'Chỉ tiêu và công thức theo mẫu 03/TNDN của Thông tư 89/2026/TT-BTC; thuế suất theo Điều 11 Nghị định 320/2025/NĐ-CP.',
    'citReturn.provisionalTitle': 'Mức 80% tạm nộp trong năm',
    'citReturn.provisional.meets': 'Số tạm nộp đạt {percent} số thuế ({amount}).',
    'citReturn.provisional.short': 'Số tạm nộp chưa đạt {percent} số thuế ({amount}).',
    'citReturn.appendicesTitle': 'Phụ lục (chưa lập)',
    'citReturn.appendicesWhy': 'Sổ sách không có số liệu cho các phụ lục này: kế toán lập những phụ lục áp dụng.',
    'citReturn.appendix.03-2': '03-2/TNDN: chuyển lỗ',
    'citReturn.appendix.03-3': '03-3A, 03-3C, 03-3D/TNDN: ưu đãi thuế',
    'citReturn.appendix.03-4': '03-4/TNDN: thuế đã nộp ở nước ngoài',
    'citReturn.appendix.03-5': '03-5/TNDN: chuyển nhượng bất động sản',
    'citReturn.appendix.03-6': '03-6/TNDN: quỹ phát triển khoa học và công nghệ',
    'citReturn.appendix.03-8': '03-8, 03-8A, 03-8B, 03-8C/TNDN: phân bổ số thuế cho các tỉnh',
    'citReturn.appendix.03-9': '03-9/TNDN: thuế tạm nộp đối với bất động sản thu tiền theo tiến độ',
    'citReturn.why.adjustments': 'Các khoản điều chỉnh mà sổ sách không đánh dấu: kế toán điền.',
    'citReturn.why.relatedParties': 'Giao dịch liên kết (giá và lãi vay): không có trong sổ sách.',
    'citReturn.why.abroad': 'Thuế đã nộp ở nước ngoài (phụ lục 03-4): không có trong sổ sách.',
    'citReturn.why.losses': 'Chuyển lỗ (phụ lục 03-2): lấy từ quyết toán các năm trước, không từ sổ sách.',
    'citReturn.why.fund': 'Quỹ phát triển khoa học và công nghệ (phụ lục 03-6).',
    'citReturn.why.incentives': 'Ưu đãi thuế (phụ lục 03-3A, 03-3C, 03-3D).',
    'citReturn.why.treaties': 'Miễn, giảm theo Hiệp định thuế.',
    'citReturn.why.realEstate': 'Chuyển nhượng bất động sản (phụ lục 03-5, 03-9): sổ sách không tách riêng; toàn bộ thu nhập chịu thuế nằm ở [B14].',
    'citReturn.issue.rate.lower': 'Tổng doanh thu năm {prior} là {total} (bán hàng và cung cấp dịch vụ, doanh thu tài chính và thu nhập khác), nên có thể áp dụng thuế suất {rate}%.',
    'citReturn.issue.rate.differs': 'Bạn đã nhập {given}%, nhưng tổng doanh thu năm {prior} là {total} (bán hàng và cung cấp dịch vụ, doanh thu tài chính và thu nhập khác), ứng với thuế suất {rate}%.',
    'citReturn.issue.rate.differsSoFar': 'Bạn đã nhập {given}%, nhưng chỉ riêng {months} trong 12 tháng của năm {prior} sổ sách đã có doanh thu {total}, ứng với thuế suất ít nhất {rate}%.',
    'citReturn.issue.rate.nothingBooked': 'Sổ sách không có phát sinh nào của năm {prior}, nên Pacioli không xác định được có áp dụng 15% hoặc 17% hay không. Công ty thành lập trong năm {year} xét theo doanh thu của chính năm {year}: không quá 3 tỷ đồng thì 15%, không quá 50 tỷ đồng thì 17%.',
    'citReturn.issue.rate.someMonths': 'Sổ sách chỉ có phát sinh ở {months} trong 12 tháng của năm {prior} (doanh thu {total}), nên Pacioli không xác định được có áp dụng 15% hoặc 17% hay không. Công ty bắt đầu hoạt động trong năm {prior} lấy doanh thu năm đó chia cho số tháng hoạt động rồi nhân với 12. Tháng thành lập, chuyển đổi loại hình, hợp nhất, sáp nhập, chia, tách được tính đủ tháng (Điều 11 khoản 4 điểm a).',
    'citReturn.issue.rate.leftOut': 'Doanh thu năm {prior} chưa gồm các khoản chênh lệch tỷ giá chưa có số tiền bằng VND, nên Pacioli không xác định được có áp dụng 15% hoặc 17% hay không.',
    'citReturn.issue.rate.tt132': 'Năm {prior} thuộc năm tài chính vẫn theo Thông tư 132, Pacioli không lập B02-DNSN cho năm đó, nên không xác định được có áp dụng 15% hoặc 17% hay không: hãy lấy doanh thu năm {prior} từ báo cáo đã nộp của năm đó.',
    'citReturn.issue.rate.atGeneral': 'Số thuế ở đây tính theo thuế suất phổ thông 20%; nhập thuế suất ở trên khi kế toán xác nhận.',
    'citReturn.issue.rate.atGiven': 'Số thuế ở đây tính theo {given}% bạn đã nhập: hãy kiểm tra trước khi nộp tờ khai.',
    'citReturn.issue.rate.related': 'Có bên liên kết được đánh dấu trong năm {year}. Thuế suất 15% và 17% không áp dụng cho công ty con hoặc công ty có quan hệ liên kết, trừ khi doanh nghiệp liên kết đó cũng nằm trong các mức doanh thu này. Doanh nghiệp đó có đáp ứng không? Sổ sách không cho biết. Nếu không, thuế suất của công ty là 20%. Số liệu ở đây không thay đổi.',
    'citReturn.issue.rate.cooperative': 'Hợp tác xã được áp dụng thuế suất 15% và 17% theo cùng điều kiện như công ty (Nghị định 320/2025: điểm d khoản 1 Điều 2 và Điều 11). Nếu hoạt động trong lĩnh vực nông nghiệp, lâm nghiệp, ngư nghiệp hoặc diêm nghiệp, hợp tác xã có thể nộp ít hơn. Thu nhập từ trồng trọt, chăn nuôi, nuôi trồng, chế biến nông sản, thủy sản và sản xuất muối có thể được miễn thuế (khoản 1 Điều 4); ở địa bàn khó khăn, toàn bộ thu nhập có thể được miễn thuế (khoản 2 Điều 4); ở nơi khác, phần còn lại có thể chịu thuế suất 10% (điểm d khoản 2 Điều 19). Sổ sách không cho biết trường hợp nào áp dụng: hãy hỏi kế toán. Số liệu ở đây không thay đổi.',
    'citReturn.issue.paidLate': 'Nộp cho năm {year} sau ngày {date}, nên không tính vào [G2] (ghi chú 3 của mẫu):',
    'citReturn.rate': 'Thuế suất TNDN (%)',
    'citReturn.rateHelp': 'Để trống nếu áp dụng thuế suất phổ thông 20%. Theo tổng doanh thu năm trước liền kề: 15% nếu không quá 3 tỷ đồng, 17% nếu trên 3 tỷ đến không quá 50 tỷ đồng. Chỉ nhập khi kế toán đã xác nhận.',
    'citReturn.accounts': 'Tài khoản chi phí không được trừ ([B4])',
    'citReturn.accountsHelp': 'Đánh dấu các tài khoản có số phát sinh trong năm không được trừ, như tiền phạt. Một tài khoản gồm cả các tài khoản con. Hệ thống tài khoản không tự đánh dấu tài khoản nào.',
    'citReturn.accountsNone': 'Hệ thống tài khoản không có tài khoản chi phí nào có số hiệu.',
    'citReturn.accountsUnread': 'Không đọc được hệ thống tài khoản, nên không thể đánh dấu tài khoản ở đây.',
    'citReturn.accountsOther': 'Cũng được chọn, không có trong danh sách: {list}.',
    'citReturn.leaveOut': 'Bỏ {list}',
    'citReturn.interest.interestAccounts': 'Tài khoản ghi chi phí lãi vay',
    'citReturn.interest.interestAccountsHelp': 'Đánh dấu các tài khoản chi phí tài chính (635) ghi lãi tiền vay. Tài khoản bao gồm cả các tài khoản con.',
    'citReturn.interest.interestIncomeAccounts': 'Tài khoản ghi lãi tiền gửi và lãi cho vay',
    'citReturn.interest.interestIncomeAccountsHelp': 'Đánh dấu các tài khoản doanh thu hoạt động tài chính (515) ghi lãi tiền gửi và lãi cho vay: khoản này được trừ vào chi phí lãi vay. Không chọn lãi tỷ giá và cổ tức. Không đánh dấu tài khoản nào thì không trừ gì.',
    'citReturn.interest.singleInterestAccounts': '{code} không có tài khoản con. Pacioli tự loại ra phần lỗ tỷ giá do chính Pacioli ghi sổ khi thanh toán, chuyển tiền và đánh giá lại. Mọi số phát sinh khác trên tài khoản này đều được tính, kể cả lỗ tỷ giá nhập tay: nếu một phần trong đó không phải lãi vay, hãy hỏi kế toán của bạn số lãi vay riêng.',
    'citReturn.interest.singleInterestIncomeAccounts': '{code} không có tài khoản con. Pacioli tự loại ra phần lãi tỷ giá do chính Pacioli ghi sổ khi thanh toán, chuyển tiền và đánh giá lại. Mọi số phát sinh khác trên tài khoản này đều được tính, kể cả cổ tức và lãi tỷ giá nhập tay: nếu một phần trong đó không phải lãi tiền gửi hay lãi cho vay, hãy hỏi kế toán của bạn số lãi này riêng.',
    'citReturn.interest.noAccountInterestAccounts': 'Hệ thống tài khoản không có tài khoản 635, nên không có chi phí lãi vay để giới hạn.',
    'citReturn.interest.noAccountInterestIncomeAccounts': 'Hệ thống tài khoản không có tài khoản 515, nên không có khoản nào được trừ vào chi phí lãi vay.',
    'citReturn.priorYearHelp': 'Số thuế quyết toán còn thiếu của năm trước, hạch toán vào 3334 trong quý 1: không tính vào [G2]. Để trống nếu không có.',
    'citReturn.show': 'Xem tờ khai',
    'citReturn.saveAndShow': 'Lưu và xem tờ khai',
    'citReturn.choices.tagSaved': 'Đã lưu',
    'citReturn.choices.tagLink': 'Từ đường liên kết (chưa lưu)',
    'citReturn.choices.tagEdited': 'Đã sửa, chưa lưu',
    'citReturn.choices.fromLink': 'Lần xem này dùng các lựa chọn từ đường liên kết: {list}. Các lựa chọn đã lưu không thay đổi.',
    'citReturn.choices.useSaved': 'Dùng các lựa chọn đã lưu',
    'citReturn.choices.notOwner': 'Chỉ chủ doanh nghiệp lưu được các lựa chọn này. Thay đổi của bạn chỉ áp dụng cho lần xem này.',
    'citReturn.choices.saveFailed': 'Chưa lưu được các lựa chọn: {why} Tờ khai bên dưới chỉ dùng chúng cho lần xem này.',
    'citReturn.choices.saved': 'Đã lưu. Tờ khai, bản in và tệp CSV dùng các lựa chọn này cho đến khi bạn thay đổi.',
    'citReturn.choices.reason': 'Lưu trên trang tờ khai quyết toán thuế TNDN',
    'citReturn.choices.name.nonDeductibleAccounts': 'các tài khoản chi phí không được trừ',
    'citReturn.choices.name.interestAccounts': 'các tài khoản lãi vay',
    'citReturn.choices.name.interestIncomeAccounts': 'các tài khoản thu nhập lãi',
    'citReturn.choices.name.rate': 'thuế suất',
    'citReturn.choices.name.priorYearInQ1': 'thuế năm trước hạch toán trong quý 1',
    'citReturn.line.A1': 'Tổng lợi nhuận kế toán trước thuế thu nhập doanh nghiệp',
    'citReturn.line.B1': 'Điều chỉnh tăng tổng lợi nhuận trước thuế thu nhập doanh nghiệp (B1 = B2+B3+B4+B5+B6+B7)',
    'citReturn.line.B4': 'Các khoản chi không được trừ khi xác định thu nhập chịu thuế',
    'citReturn.line.B8': 'Điều chỉnh giảm tổng lợi nhuận trước thuế thu nhập doanh nghiệp (B8 = B9+B10+B11+B12)',
    'citReturn.line.B13': 'Tổng thu nhập chịu thuế (B13 = A1 + B1 − B8)',
    'citReturn.line.B14': 'Thu nhập chịu thuế từ hoạt động sản xuất kinh doanh',
    'citReturn.line.C1': 'Thu nhập chịu thuế (C1 = B14)',
    'citReturn.line.C4': 'Thu nhập tính thuế (TNTT) (C4 = C1 − C2 − C3)',
    'citReturn.line.C6': 'TNTT sau khi đã trích lập quỹ khoa học công nghệ (C6 = C4 − C5 = C7 + C8)',
    'citReturn.line.C7': 'Thu nhập tính thuế áp dụng thuế suất phổ thông',
    'citReturn.line.C7a': 'Thuế suất phổ thông (%)',
    'citReturn.line.C8': 'Thu nhập tính thuế tính theo thuế suất không ưu đãi khác',
    'citReturn.line.C8a': 'Thuế suất không ưu đãi khác (%)',
    'citReturn.line.C9': 'Thuế TNDN từ hoạt động SXKD tính theo thuế suất không ưu đãi (C9 = C7 × C7a + C8 × C8a)',
    'citReturn.line.C17': 'Thuế TNDN phải nộp của hoạt động sản xuất kinh doanh (C17 = C9 − C10 − C14 − C15 − C16)',
    'citReturn.line.E': 'Số thuế TNDN phải nộp quyết toán trong kỳ (E = E1 + E2 + E5)',
    'citReturn.line.E1': 'Thuế TNDN của hoạt động sản xuất kinh doanh',
    'citReturn.line.G': 'Số thuế TNDN đã tạm nộp (G = G1 + G2 + G3 + G4 + G5)',
    'citReturn.line.G1': 'Thuế TNDN nộp thừa kỳ trước chuyển sang kỳ này',
    'citReturn.line.G2': 'Thuế TNDN đã tạm nộp trong năm',
    'citReturn.line.H': 'Chênh lệch giữa số thuế phải nộp và số thuế đã tạm nộp',
    'citReturn.line.H1': 'Chênh lệch … của hoạt động sản xuất kinh doanh (H1 = E1 + E5 − G2)',
    'citReturn.line.I': 'Số thuế TNDN còn phải nộp đến thời hạn nộp hồ sơ khai quyết toán thuế (I = E − G = I1 + I2)',
    'citReturn.line.I1': 'Thuế TNDN còn phải nộp của hoạt động sản xuất kinh doanh (I1 = E1 + E5 − G1 − G2)',
    'citReturn.problem.rate': 'Một tỷ lệ phần trăm lớn hơn 0 và không quá 50, như 15 hoặc 17.',
    'citReturn.problem.accounts': 'Số hiệu tài khoản không chứa dấu phẩy.',
    'citReturn.problem.accountMissing': 'Tài khoản {code} không có trong hệ thống tài khoản của công ty.',
    'citReturn.problem.accountNotExpense': '{code} không phải tài khoản chi phí.',
    'citReturn.problem.notUnder635': '{code} không thuộc tài khoản 635. Hãy đánh dấu các tài khoản 635 ghi chi phí lãi vay.',
    'citReturn.problem.notUnder515': '{code} không thuộc tài khoản 515. Hãy đánh dấu các tài khoản 515 ghi lãi tiền gửi và lãi cho vay.',
    'citReturn.cap.title': 'Giới hạn chi phí lãi vay (Nghị định 255/2026/NĐ-CP, khoản 3 Điều 16)',
    'citReturn.cap.why': 'Hiển thị vì trong năm công ty có bên liên kết. Mức trần áp dụng cho doanh nghiệp có giao dịch liên kết: nếu trong năm không phát sinh giao dịch nào thì không áp dụng.',
    'citReturn.cap.help': 'Không áp dụng cho tổ chức tín dụng, tổ chức kinh doanh bảo hiểm; các khoản vay ODA, vay ưu đãi của Chính phủ theo phương thức Chính phủ đi vay nước ngoài cho doanh nghiệp vay lại; các khoản vay thực hiện chương trình mục tiêu quốc gia hoặc dự án phúc lợi xã hội của Nhà nước (nhà ở tái định cư, nhà ở công nhân, sinh viên, nhà ở xã hội và dự án phúc lợi công cộng khác).',
    'citReturn.cap.prompt': 'Đánh dấu các tài khoản ghi chi phí lãi vay ở trên để xem mức trần.',
    'citReturn.cap.row.profit': 'Lợi nhuận thuần từ hoạt động kinh doanh',
    'citReturn.cap.row.interestAccountsTotal': 'Trên các tài khoản 635 đã chọn',
    'citReturn.cap.row.exchangeLosses': 'trừ lỗ tỷ giá do Pacioli ghi sổ',
    'citReturn.cap.row.interestIncomeAccountsTotal': 'Trên các tài khoản 515 đã chọn',
    'citReturn.cap.row.exchangeGains': 'trừ lãi tỷ giá do Pacioli ghi sổ',
    'citReturn.cap.row.interestExpense': 'Chi phí lãi vay',
    'citReturn.cap.row.interestIncome': 'trừ lãi tiền gửi và lãi cho vay',
    'citReturn.cap.row.netInterest': 'Chi phí lãi vay thuần',
    'citReturn.cap.row.depreciation': 'Khấu hao',
    'citReturn.cap.row.base': 'Cơ sở: lợi nhuận + chi phí lãi vay thuần + khấu hao',
    'citReturn.cap.row.cap': 'Mức trần: 30% cơ sở',
    'citReturn.cap.row.over': 'Phần vượt mức trần',
    'citReturn.cap.incomeNone': 'Chưa đánh dấu tài khoản nào: không trừ gì.',
    'citReturn.cap.over': 'Theo quy định, {over} vượt mức trần không được trừ trong năm nay và được chuyển sang các kỳ sau, liên tục không quá 5 năm. Tờ khai ở trên vẫn đang trừ khoản này: ghi vào chỉ tiêu nào trên 03/TNDN là do kế toán của bạn quyết định.',
    'citReturn.cap.baseZero': 'Cơ sở bằng 0 hoặc âm nên mức trần bằng 0. Hãy hỏi kế toán của bạn về cách áp dụng khoản 3 Điều 16.',
    'citReturn.cap.within': 'Chi phí lãi vay thuần năm nay nằm trong mức trần.',
    'citReturn.cap.exchangeLeftOut.other': 'Chênh lệch tỷ giá do Pacioli ghi sổ khi thanh toán, chuyển tiền và đánh giá lại ({count} bút toán: {list}) được loại ra vì không phải tiền lãi. Riêng chênh lệch tỷ giá của khoản vay bằng ngoại tệ có thể được tính là lãi vay: hãy hỏi kế toán của bạn.',
    'citReturn.refused.formNotVerified': 'Năm {year} trước năm 2026: quyết toán năm đó dùng mẫu cũ mà Pacioli chưa đối chiếu, nên ở đây không có 03/TNDN cho năm đó.',
    'citReturn.chooseYear': 'Chọn một năm từ {first}',
    'citReturn.ticked': 'Đã chọn: {codes}',
    'citReturn.tickedNone': 'Chưa chọn tài khoản nào',
    'citReturn.refused.calendarYearOnly': 'Năm tài chính của công ty không bắt đầu từ ngày 1 tháng 1: 03/TNDN ở đây chỉ đọc theo năm dương lịch.',
    'citReturn.refused.tt132Year': 'Năm {year} của doanh nghiệp siêu nhỏ vẫn theo Thông tư 132: năm tài chính bắt đầu trước ngày 1/7/2026. Pacioli không lập báo cáo theo Thông tư 132, nên ở đây không có tờ khai 03/TNDN năm {year}. Từ năm sau, số liệu lấy từ B02-DNSN của doanh nghiệp.',
    'citReturn.refused.typeChanged': 'Doanh nghiệp trở thành doanh nghiệp siêu nhỏ trong năm {year}, nên sổ năm đó một phần theo thông tư khác. Ở đây không có tờ khai 03/TNDN năm {year}: kế toán của doanh nghiệp lập.',
    'citReturn.refused.noTaxGroup': 'Chưa chọn nhóm thuế cho cả năm {year}. Hãy chọn nhóm thuế của doanh nghiệp từ ngày 1/1/{year} trong Cài đặt; tờ khai theo nhóm đó.',
    'citReturn.refused.noTaxGroupByOwner': 'Chưa chọn nhóm thuế cho cả năm {year}. Chủ doanh nghiệp chọn nhóm thuế từ ngày 1/1/{year} trong Cài đặt; tờ khai theo nhóm đó.',
    'citReturn.refused.taxGroupChanged': 'Trong một phần năm {year} doanh nghiệp nộp thuế TNDN theo tỷ lệ % trên doanh thu (nhóm 1 hoặc 3), nên tờ khai 03/TNDN không bao trọn cả năm. Ở đây không có tờ khai năm {year}: kế toán của doanh nghiệp lập.',
    'citReturn.refused.citOnRevenue': 'Theo nhóm thuế, doanh nghiệp nộp thuế TNDN theo tỷ lệ % trên doanh thu, không theo thu nhập tính thuế, nên tờ khai 03/TNDN không áp dụng. Chưa rõ doanh nghiệp nộp tờ khai nào (câu hỏi cho kế toán). Thuế trên doanh thu có ở trang Thuế trên doanh thu.',
    'citReturn.refused.foreignBooks': 'Doanh nghiệp ghi sổ bằng một đồng tiền khác. Tờ khai 03/TNDN cần báo cáo kết quả kinh doanh bằng đồng Việt Nam (B02-DNSN), và Pacioli không lập báo cáo này từ sổ ghi bằng đồng tiền khác, nên ở đây không có tờ khai. Hãy nhờ kế toán lập từ sổ bằng đồng Việt Nam hoặc báo cáo bằng VND.',
    'citQuarters.refused.tt132Year': 'Năm {year} vẫn theo Thông tư 132 đối với doanh nghiệp siêu nhỏ: năm tài chính bắt đầu trước ngày 1/7/2026. Pacioli không lập báo cáo theo Thông tư 132, nên ở đây không có số liệu theo quý của năm {year}. Từ năm sau, số liệu được đọc từ sổ của chính doanh nghiệp.',
    'citQuarters.refused.typeChanged': 'Doanh nghiệp trở thành doanh nghiệp siêu nhỏ trong năm {year}, nên sổ của năm đó có một phần theo thông tư khác. Ở đây không có số liệu theo quý của năm {year}: kế toán của doanh nghiệp sẽ tính.',
    'citQuarters.refused.noTaxGroup': 'Chưa đặt nhóm thuế cho cả năm {year}. Hãy đặt nhóm thuế của doanh nghiệp từ ngày 1/1/{year} trong Cài đặt, số liệu theo quý sẽ theo nhóm đó.',
    'citQuarters.refused.noTaxGroupByOwner': 'Chưa đặt nhóm thuế cho cả năm {year}. Chủ doanh nghiệp đặt nhóm thuế từ ngày 1/1/{year} trong Cài đặt, số liệu theo quý sẽ theo nhóm đó.',
    'citQuarters.refused.taxGroupChanged': 'Trong một phần năm {year}, doanh nghiệp nộp thuế thu nhập doanh nghiệp theo tỷ lệ % trên doanh thu (nhóm thuế 1 hoặc 3), nên số liệu theo quý ở đây không bao trùm cả năm. Ở đây không có số liệu của năm {year}: kế toán của doanh nghiệp sẽ tính.',
    'citQuarters.refused.citOnRevenue': 'Ở nhóm thuế của mình, doanh nghiệp nộp thuế thu nhập doanh nghiệp theo tỷ lệ % trên doanh thu, không theo thu nhập tính thuế, nên ở đây không có số liệu theo quý trên lợi nhuận. Thuế trên doanh thu có ở trang Thuế trên doanh thu.',
    'citQuarters.refused.foreignBooks': 'Doanh nghiệp ghi sổ bằng một đồng tiền khác. Số liệu theo quý cần số liệu bằng đồng Việt Nam, và Pacioli không tính từ sổ ghi bằng đồng tiền khác, nên ở đây không có số liệu theo quý. Hãy nhờ kế toán tính từ sổ bằng đồng Việt Nam hoặc báo cáo bằng VND.',
    'citReturn.refused.taxGroupLink': 'Đặt nhóm thuế',
    'citReturn.refused.revenueTaxLink': 'Mở Thuế trên doanh thu',
    'citReturn.refused.nextYearLink': 'Xem năm {year}',
    'vat.title': 'Bảng kê hóa đơn VAT',
    'vat.kind.sales': 'Bán ra',
    'vat.kind.purchase': 'Mua vào',
    'vat.emptySales': 'Không có hóa đơn bán ra từ {from} đến {to}',
    'vat.emptyPurchase': 'Không có hóa đơn mua vào từ {from} đến {to}',
    'vat.accounts': 'Thuế VAT lấy từ {accounts}',
    'vat.inCostAll': 'Công ty không được khấu trừ khoản thuế GTGT này. Thuế đã tính vào chi phí hoặc giá gốc.',
    'vat.inCostSome': 'Công ty không được khấu trừ {amount} trong số thuế GTGT này. Khoản đó đã tính vào chi phí hoặc giá gốc.',
    'vat.inCostRow': 'đã tính vào chi phí hoặc giá gốc',
    'vat.col.rate': 'Thuế suất',
    'vat.col.invoices': 'Số hóa đơn',
    'vat.col.net': 'Doanh số chưa thuế',
    'vat.col.vat': 'Thuế GTGT',
    'vat.col.invoice': 'Hóa đơn',
    'vat.col.number': 'Ký hiệu / số',
    'vat.col.taxId': 'MST',
    'vat.return': 'hóa đơn điều chỉnh giảm',
    // Task vp1 (issue 154): a line with no VAT template; the count over the
    // VAT invoice list and the GST register.
    'vat.rate.none': 'Không có thuế suất',
    'invoiceList.count.invoices.other': '{count} hóa đơn',
    'invoiceList.count.lines.other': '{count} dòng',
    'activity.title': 'Hoạt động của agent',
    'activity.col.when': 'Thời điểm',
    'activity.col.tool': 'Công cụ',
    'activity.col.agent': 'Agent',
    'activity.col.what': 'Đối tượng',
    'activity.col.reason': 'Lý do của agent',
    'activity.status.completed': 'Xong',
    'activity.status.failed': 'Lỗi',
    'activity.status.pending': 'Đang chạy',
    'activity.more': 'Hoạt động cũ hơn',
    'activity.empty': 'Agent chưa làm gì',
    'activity.emptyHelp':
      'Mỗi thay đổi agent thực hiện trên sổ sách sẽ hiện ở đây, kèm lý do.',
    // #11: drafts made in the approval UI, self-approval, Settings.
    'filter.selfApproved': 'Tự duyệt',
    'new.journalEntry': 'Bút toán mới',
    'decision.selfBadge': 'Tự duyệt',
    'draft.title.journalEntry': 'Bút toán mới',
    'draft.intro':
      'Bạn lập chứng từ nháp ở đây; không gì được ghi sổ cho đến khi được duyệt. Nếu bạn tự duyệt chứng từ của mình, quyết định sẽ ghi là tự duyệt.',
    'draft.date': 'Ngày',
    'draft.remark': 'Diễn giải',
    'draft.reference': 'Số tham chiếu (không bắt buộc)',
    'draft.lines': 'Các dòng',
    'draft.col.account': 'Tài khoản',
    'draft.col.party': 'Đối tượng (dòng phải thu hoặc phải trả)',
    'draft.col.debit': 'Nợ',
    'draft.col.credit': 'Có',
    'draft.line': 'Dòng {n}',
    'draft.addLine': 'Thêm dòng',
    'draft.removeLine': 'Xóa dòng {n}',
    'draft.totals': 'Tổng Nợ {debit} · tổng Có {credit}',
    'draft.difference': 'Chênh lệch {difference}',
    'draft.balanced': 'Cân bằng',
    'draft.save': 'Lưu nháp',
    'draft.saving': 'Đang lưu…',
    'draft.saved': 'Đã lưu nháp {name}. Chưa có gì được ghi sổ.',
    'draft.openDraft': 'Mở chứng từ nháp',
    'draft.fix': 'Hãy sửa các trường được đánh dấu bên dưới.',
    'draft.refused': 'Máy chủ từ chối chứng từ nháp: {message}',
    'draft.approvePost': 'Duyệt và ghi sổ',
    'draft.confirm.title': 'Duyệt và ghi sổ chứng từ nháp {name} của bạn?',
    'draft.confirm.own':
      'Bạn đã lập chứng từ này. Tự duyệt sẽ được ghi lại là tự duyệt, kèm tên bạn.',
    'draft.confirm.posts': 'Những gì được ghi sổ',
    'draft.confirm.files': 'Các tệp được ký kèm',
    'draft.confirm.noFiles': 'Không có tệp: bản nháp này chưa đính kèm tệp nào.',
    'draft.confirm.reason': 'Lý do (bắt buộc, lưu cùng quyết định)',
    'draft.confirm.send': 'Đồng ý, duyệt và ghi sổ',
    'draft.confirm.cancel': 'Quay lại',
    'draft.confirm.sending': 'Đang duyệt và ghi sổ…',
    'draft.issue.date': 'Hãy nhập ngày.',
    'draft.issue.twoLines': 'Bút toán cần ít nhất hai dòng.',
    'draft.issue.account': 'Hãy chọn tài khoản.',
    'draft.issue.amountFormat': 'Số tiền dạng số, ví dụ 1500000 hoặc 12.50.',
    'draft.issue.amountWhole': 'Đồng tiền này chỉ nhận số nguyên.',
    'draft.issue.amountDecimals': 'Tối đa {decimals} chữ số thập phân.',
    'draft.issue.oneSide': 'Chỉ Nợ hoặc Có, không cả hai.',
    'draft.issue.amount': 'Hãy nhập số Nợ hoặc Có.',
    'draft.issue.balance':
      'Tổng Nợ {debit} và tổng Có {credit} chênh lệch {difference}.',
    'decision.selfApproved':
      'Do {name} lập và duyệt ({kind}, tự duyệt) lúc {at}',
    'new.salesInvoice': 'Hóa đơn bán hàng mới',
    'new.purchaseInvoice': 'Hóa đơn mua hàng mới',
    'nav.settings': 'Cài đặt',
    'draft.sales.title': 'Hóa đơn bán hàng mới',
    'draft.sales.party': 'Khách hàng',
    'draft.sales.partyHelp': 'Tên khách hàng như trong sổ sách.',
    'draft.sales.rate': 'Đơn giá bán',
    'draft.sales.account': 'Tài khoản phải thu (không bắt buộc)',
    'draft.sales.accountHelp':
      'Để trống để dùng tài khoản mặc định của khách hàng. Khách hàng chưa có tài khoản phải thu mặc định thì cần chọn ở đây.',
    'draft.sales.another': 'Hóa đơn bán hàng mới',
    'draft.purchase.title': 'Hóa đơn mua hàng mới',
    'draft.purchase.party': 'Nhà cung cấp',
    'draft.purchase.partyHelp': 'Tên nhà cung cấp như trong sổ sách.',
    'draft.purchase.rate': 'Đơn giá mua',
    'draft.purchase.account': 'Tài khoản phải trả (không bắt buộc)',
    'draft.purchase.accountHelp':
      'Để trống để dùng tài khoản mặc định của nhà cung cấp. Nhà cung cấp chưa có tài khoản phải trả mặc định thì cần chọn ở đây.',
    'draft.purchase.invoiceSeries':
      'Ký hiệu hóa đơn GTGT (không bắt buộc)',
    'draft.purchase.invoiceNumber':
      'Số hóa đơn GTGT (không bắt buộc)',
    'draft.purchase.vatInvoiceHelp':
      'Theo hóa đơn GTGT của người bán, nếu có: ký hiệu, có hoặc không có số mẫu ở đầu (1C26TAA hoặc C26TAA), và số hóa đơn. Pacioli ghi mỗi hóa đơn GTGT một lần.',
    'draft.issue.vatInvoicePair':
      'Hãy nhập cả ký hiệu và số hóa đơn.',
    'draft.issue.vatInvoiceInBooks':
      'Hóa đơn GTGT này đã có trong sổ: {document}.',
    'draft.purchase.another': 'Hóa đơn mua hàng mới',
    'draft.items': 'Hàng hóa, dịch vụ',
    'draft.col.item': 'Mặt hàng',
    'draft.col.quantity': 'Số lượng',
    'draft.col.tax': 'Thuế',
    'draft.col.description': 'Mô tả (không bắt buộc)',
    'draft.noTax': 'Không thuế',
    'draft.subtotal': 'Số lượng × đơn giá, chưa thuế: {amount}',
    'draft.taxByCore':
      'Thuế và tổng tiền được tính khi lưu; bạn xem lại trước khi duyệt.',
    'draft.terms': 'Điều khoản (không bắt buộc)',
    'draft.supplierReference': 'Số hóa đơn của nhà cung cấp (không bắt buộc)',
    'draft.supplierReferenceHelp':
      'Số in trên hóa đơn của nhà cung cấp. Số bị lặp lại được đánh dấu là có thể trùng, không bị từ chối.',
    'draft.issue.party': 'Hãy nhập tên.',
    'draft.issue.oneItem': 'Hóa đơn cần ít nhất một mặt hàng.',
    'draft.issue.item': 'Hãy nhập mặt hàng.',
    'draft.issue.quantity': 'Số lượng lớn hơn 0, ví dụ 2 hoặc 1.5.',
    'draft.issue.rate': 'Hãy nhập đơn giá.',
    'own.ask': 'Gửi xin duyệt',
    'own.request': 'Yêu cầu',
    'own.postNow': 'Ghi sổ',
    'own.openApproval': 'Mở yêu cầu duyệt',
    'own.asked':
      'Đã gửi xin duyệt: {id} chờ người duyệt. Người lập ghi sổ từ trang của yêu cầu khi đã được duyệt.',
    'own.secondOn':
      'Công ty này yêu cầu người duyệt thứ hai: một người khác bạn duyệt chứng từ bạn lập. Hãy gửi xin duyệt.',
    'own.postedSelf':
      'Bạn đã duyệt (tự duyệt) và ghi sổ: {name}, yêu cầu {id}.',
    'own.posted': 'Đã duyệt và ghi sổ: {name}, yêu cầu {id}.',
    'own.postedHere': 'Đã ghi sổ: {name}.',
    'own.readyToPost': 'Đã duyệt, lập trên giao diện duyệt: ghi sổ từ đây.',
    'own.draftedInUi': 'lập trên giao diện',
    'own.draftedBy': 'Do {name} lập trên giao diện duyệt',
    'own.reasonLabel': 'Lý do',
    'own.requestAgainText':
      'Lập tại đây và được duyệt bằng mã người duyệt trước đây: chưa thể ghi sổ như hiện tại. Hãy xin duyệt lại, rồi duyệt yêu cầu mới.',
    'own.requestAgain': 'Xin duyệt lại',
    'own.twoMakers':
      'Cả hai người cùng lập lô này.',
    'own.askedAgainFor':
      '{by} đã xin duyệt lại lúc {at}, cho bản nháp của {drafter}.',
    'own.askedAgainBy': '{by} đã xin duyệt lại lúc {at}.',
    'own.earlierKey': '{id} đã được duyệt bằng mã người duyệt trước đây.',
    'own.earlierInvalid':
      '{id} đã được duyệt, nhưng chữ ký không xác minh được bằng mã hiện tại.',
    'own.requestedAgain': 'Đã xin duyệt lại:',
    'own.requestFailed': 'Chưa gửi xin duyệt: {message}',
    'own.failed': 'Chưa duyệt hoặc chưa ghi sổ: {message}',
    'own.note.self':
      'Bạn đã lập chứng từ này. Tự duyệt sẽ được ghi lại là tự duyệt, kèm tên bạn.',
    'own.note.second':
      'Bạn đã lập chứng từ này, và công ty yêu cầu người duyệt thứ hai: người khác phải duyệt. Bạn duyệt sẽ bị từ chối.',
    'own.note.cashiersSecond':
      'Bạn đã kiểm đếm hoặc xin duyệt lần đóng ca này, và công ty yêu cầu người duyệt thứ hai: người khác phải duyệt. Bạn duyệt sẽ bị từ chối.',
    'own.note.cashiersSelf':
      'Bạn đã kiểm đếm hoặc xin duyệt lần đóng ca này. Nếu bạn tự duyệt, việc này được ghi là tự phê duyệt, kèm tên bạn.',
    'own.note.cashiersWayOut':
      'Nếu không có người duyệt nào khác, hãy từ chối lô này. Sau đó {name} đăng nhập tại quầy và yêu cầu phê duyệt lại trên trang của ca, rồi bạn có thể duyệt lô đó.',
    'own.note.countedWayOut':
      'Nếu không có người duyệt nào khác, chủ công ty có thể thêm người duyệt ở trang “Mã đăng nhập”, hoặc tắt yêu cầu người duyệt thứ hai trong Cài đặt. Khi đó lô này có thể được duyệt.',
    'own.note.twoWayOut':
      'Nếu chỉ có hai người có quyền duyệt, hãy từ chối lô này. Sau đó {name} yêu cầu phê duyệt lại trên trang của ca, và {second} có thể duyệt lô mới.',
    'own.note.delegate':
      'Delegate không thể duyệt chứng từ do chính chủ thể của mình lập ({name}). Một Human, hoặc người duyệt khác, quyết định.',
    'own.refused.selfApproval':
      'Delegate không thể duyệt chứng từ do cùng chủ thể lập. Một Human, hoặc người duyệt khác, phải quyết định. Chưa có gì được quyết định.',
    'own.refused.secondApprover':
      'Công ty này yêu cầu người duyệt thứ hai: bạn không thể duyệt những gì chính bạn lập, hoặc những gì agent lập cho bạn. Chưa có gì được duyệt hoặc ghi sổ.',
    'own.refused.agentsRequest':
      'Agent đã gửi yêu cầu duyệt này nên agent ghi sổ. Giao diện duyệt chỉ ghi sổ chứng từ do người lập tại đây. Chưa có gì được ghi sổ.',
    'own.refused.pending': 'Chưa được duyệt. Chưa có gì được ghi sổ.',
    'own.refused.rejected': 'Đã bị từ chối. Chưa có gì được ghi sổ.',
    'own.refused.stale':
      'Chứng từ đã thay đổi sau khi được duyệt. Hãy gửi xin duyệt lại. Chưa có gì được ghi sổ.',
    'own.refused.invalid':
      'Chữ ký của quyết định duyệt không hợp lệ. Chưa có gì được ghi sổ; hãy báo người vận hành máy chủ.',
    // #95 (ui r138): named approvers and viewers, their sign-ins and refusals.
    'signin.person.approver':
      'Đây là mã đăng nhập của người duyệt có tên: bạn duyệt, ghi sổ và lập nháp dưới tên chủ sở hữu đã đặt. Không cần nhập tên.',
    'signin.person.viewer':
      'Đây là mã đăng nhập của người xem: bạn xem sổ sách dưới tên chủ sở hữu đã đặt. Không cần nhập tên.',
    'viewer.banner':
      'Đăng nhập là {name}, người xem: bạn xem được sổ sách, không thay đổi được.',
    'app.role.viewer': 'Người xem',
    'app.role.namedApprover': 'Người duyệt (khóa riêng)',
    'credentials.refused.viewerNotAllowed':
      'Mã của người xem chỉ để xem sổ sách: báo cáo tài chính, sổ cái, ngân sách và danh sách phê duyệt. Duyệt, ghi sổ, lập nháp và cài đặt cần người duyệt.',
    'credentials.refused.ownerOnly':
      'Chỉ chủ sở hữu (khóa người duyệt của công ty) làm được việc này: tạo hoặc thu hồi mã đăng nhập, cài đặt, khóa kỳ, công ty, mã agent và thu ngân. Mã người duyệt của bạn dùng để duyệt, ghi sổ và lập nháp.',
    'credentials.refused.readNotRecorded':
      'Không ghi lại được lần xem này nên chưa có kết quả: mọi lần xem của người xem hoặc người duyệt có tên đều được ghi lại. Hãy thử lại; nếu vẫn lỗi, hãy báo chủ sở hữu.',
    'credentials.refused.nameMismatch':
      'Khóa người duyệt của chủ sở hữu duyệt dưới tên {name} (do chủ sở hữu đặt), không phải {given}. Hãy duyệt dưới tên {name}, hoặc với tư cách Delegate; người khác duyệt bằng khóa người duyệt của riêng họ. Chưa có gì được duyệt.',
    'credentials.refused.viewerTokenInvalid':
      'Mã đăng nhập người xem này đã bị thu hồi hoặc không rõ: hãy xin chủ sở hữu mã mới.',
    'credentials.refused.approverTokenInvalid':
      'Mã đăng nhập người duyệt này đã bị thu hồi hoặc không rõ: hãy xin chủ sở hữu mã mới.',
    'decision.credential.owner':
      'Quyết định bằng khóa người duyệt của chủ sở hữu.',
    'decision.credential.person':
      'Quyết định bằng khóa người duyệt riêng của họ, {id}.',
    'decision.credential.named':
      'Quyết định bằng khóa người duyệt riêng của {name}, {id}.',
    'decision.credential.revoked': '(mã đăng nhập đã thu hồi ngày {date})',
    'lapsed.revokedTitle':
      'Phê duyệt này không thể ghi sổ: mã đăng nhập đã duyệt nó đã bị thu hồi.',
    'lapsed.revokedBatchTitle':
      'Lô này không thể ghi sổ: mã đăng nhập đã duyệt lô đã bị thu hồi.',
    'lapsed.revokedRecord': 'Đã ghi:',
    'lapsed.revoked':
      '{document} được duyệt bằng khóa của một người duyệt có tên, khóa này đã bị thu hồi trước khi ghi sổ ({at}). Chứng từ không được ghi sổ. Hãy yêu cầu duyệt lại: một người duyệt khác sẽ quyết định yêu cầu mới.',
    'settings.signIns.title': 'Mã đăng nhập cho người khác',
    'settings.signIns.intro':
      'Người duyệt có tên duyệt, ghi sổ và lập nháp dưới tên của mình; người xem xem sổ sách. Tạo hoặc thu hồi mã, và xem mỗi mã đã xem những gì.',
    'settings.signIns.open': 'Mở mã đăng nhập',
    'credentials.title': 'Mã đăng nhập',
    'credentials.intro':
      'Những người có mã đăng nhập riêng. Người duyệt có tên duyệt, ghi sổ và lập nháp dưới tên của mình; người xem xem sổ sách và không thay đổi gì. Chỉ bạn, chủ sở hữu, tạo và thu hồi được.',
    'credentials.reasonRequired': 'Hãy ghi lý do.',
    'credentials.owner.title': 'Tên của bạn với tư cách chủ sở hữu',
    'credentials.owner.intro':
      'Khóa người duyệt duyệt với tư cách Người dưới tên này. Khi đã đặt, một quyết định bằng khóa dưới tên khác sẽ bị từ chối; Delegate duyệt dưới mã định danh của nó.',
    'credentials.owner.is': 'Khóa người duyệt duyệt dưới tên {name}.',
    'credentials.owner.unset':
      'Chưa đặt: khóa người duyệt duyệt dưới tên nhập khi đăng nhập.',
    'credentials.owner.name': 'Họ và tên',
    'credentials.owner.saved': 'Từ nay khóa người duyệt duyệt dưới tên {name}.',
    'credentials.make.title': 'Tạo mã đăng nhập',
    'credentials.make.kind': 'Người này làm gì',
    'credentials.kind.approver': 'Người duyệt',
    'credentials.kind.viewer': 'Người xem',
    'credentials.kindHelp.approver':
      'Duyệt, ghi sổ và lập nháp dưới tên của mình. Không có cài đặt, mã đăng nhập, công ty, thu ngân hay mã agent. Những gì họ xem đều được ghi lại.',
    'credentials.kindHelp.viewer':
      'Xem báo cáo tài chính, sổ cái, ngân sách và danh sách phê duyệt, không thay đổi gì. Những gì họ xem đều được ghi lại.',
    'credentials.make.name': 'Họ và tên',
    'credentials.make.nameHelp':
      'Người được cấp mã: quyết định và những lần xem của họ được ghi dưới tên này.',
    'credentials.make.nameRequired': 'Hãy nhập họ và tên của người này.',
    'credentials.make.nameBad': 'Dùng từ 1 đến 140 ký tự, trên một dòng.',
    'credentials.make.send.approver': 'Tạo mã người duyệt',
    'credentials.make.send.viewer': 'Tạo mã người xem',
    'credentials.made.title.approver': 'Mã người duyệt của {name}',
    'credentials.made.title.viewer': 'Mã người xem của {name}',
    'credentials.made.once':
      'Mã chỉ hiện một lần. Không thể hiện lại: nếu bị mất, hãy thu hồi và tạo mã mới.',
    'credentials.made.token': 'Mã đăng nhập',
    'credentials.made.tokenHelp.approver':
      'Hãy đưa cho chính người đó, không bao giờ cho agent. Ai có mã này đều duyệt được dưới tên họ.',
    'credentials.made.tokenHelp.viewer':
      'Hãy đưa cho chính người đó. Ai có mã này đều xem được sổ sách dưới tên họ.',
    'credentials.made.added.approver':
      'Từ nay {name} đăng nhập được với tư cách người duyệt.',
    'credentials.made.added.viewer':
      'Từ nay {name} đăng nhập được với tư cách người xem.',
    'credentials.agentNow':
      'Từ nay agent của bạn cần mã agent của công ty này cả trên máy này: có người đăng nhập ở đây bằng mã riêng. Không có mã, các lệnh gọi của nó bị từ chối.',
    'credentials.list': 'Ai có mã đăng nhập',
    'credentials.group.you': 'Bạn và agent của bạn',
    'credentials.none': 'Chưa có người duyệt có tên hay người xem nào.',
    'credentials.col.name': 'Tên',
    'credentials.col.kind': 'Loại',
    'credentials.col.made': 'Tạo',
    'credentials.col.state': 'Trạng thái',
    'credentials.madeBy': '{at}, bởi {by}',
    'credentials.active': 'Đang dùng',
    'credentials.revokedAt': 'Đã thu hồi {at} bởi {by}: {reason}',
    'credentials.revoke': 'Thu hồi',
    'credentials.revokeTitle': 'Thu hồi mã đăng nhập của {name}?',
    'credentials.revokeWhat.approver':
      'Từ thao tác tiếp theo, mã bị từ chối. Các yêu cầu họ đã duyệt mà chưa ghi sổ sẽ hết hiệu lực: mỗi yêu cầu cần quyết định mới. Các quyết định của họ vẫn được giữ như đã ghi. Không thể hoàn tác.',
    'credentials.revokeWhat.viewer':
      'Từ thao tác tiếp theo, mã bị từ chối. Những gì họ đã xem vẫn được ghi lại. Không thể hoàn tác.',
    'credentials.revoked': 'Đã thu hồi mã đăng nhập của {name}.',
    'credentials.lapsed':
      'Các yêu cầu này cần quyết định mới: {name} đã duyệt chúng và chúng chưa được ghi sổ.',
    'credentials.reads.open': 'Lịch sử xem',
    'credentials.reads.title': 'Những gì {name} đã xem',
    'credentials.reads.intro':
      'Mới nhất trước, mỗi lần 100 dòng. Mỗi lần xem được ghi lại trước khi có kết quả.',
    'credentials.reads.total.other': 'Đã ghi {count} lần xem',
    'credentials.reads.none': 'Chưa xem gì.',
    'credentials.reads.col.at': 'Thời điểm',
    'credentials.reads.col.what': 'Nội dung',
    'credentials.reads.newer': 'Mới hơn',
    'credentials.reads.older': 'Cũ hơn',
    'credentials.reads.page': 'Trang {page}/{pages}',
    'credentials.reads.close': 'Đóng',
    // #95 P2 (core-dev 0cd70773): whom the agent drafts for.
    'approval.draftedFor.owner':
      'Agent soạn cho chủ sở hữu (theo cài đặt của chủ sở hữu).',
    'approval.draftedFor.person':
      'Agent soạn cho {id} (theo cài đặt của chủ sở hữu).',
    'approval.draftedFor.unknown':
      'Agent soạn; Pacioli không biết soạn cho ai.',
    // #95 r139: Product/UX's look at r138.
    'approval.draftedFor.named':
      'Agent soạn cho {name} ({id}), theo cài đặt của chủ sở hữu.',
    'credentials.read.approvals':
      'Danh sách phê duyệt',
    'credentials.read.approval':
      'Yêu cầu duyệt {id}',
    'credentials.read.batch':
      'Lô {id}',
    'credentials.read.ledger':
      'Sổ cái tài khoản {account}',
    'credentials.read.sources':
      'Tệp gốc của {doc}',
    'credentials.read.sourceFile':
      'Một tệp gốc',
    'credentials.read.statement':
      'Bảng đối chiếu công nợ (PDF)',
    'credentials.read.accounts':
      'Hệ thống tài khoản',
    'credentials.read.session':
      'Đăng nhập',
    'credentials.read.whoami':
      'Kiểm tra ai đang đăng nhập',
    'credentials.read.company':
      'Thông tin công ty',
    'credentials.read.counts':
      'Số yêu cầu đang chờ',
    'credentials.read.times':
      '×{count}',
    'credentials.reads.hidden.other':
      'Đã ẩn {count} lần xem do chính ứng dụng thực hiện (đăng nhập, thông tin công ty, số yêu cầu chờ trên menu).',
    'credentials.reads.showAll':
      'Hiện tất cả',
    'credentials.reads.hideBackground':
      'Ẩn các lần xem của chính ứng dụng',
    'credentials.revokeLapses.other':
      'Nếu thu hồi, {count} yêu cầu {name} đã duyệt mà chưa ghi sổ sẽ hết hiệu lực: {ids}.',
    'credentials.revokeLapsesNone':
      'Không có yêu cầu nào {name} đã duyệt đang chờ ghi sổ: không có gì hết hiệu lực.',
    'credentials.revokeLapsesLookup':
      'Trang này tra trong danh sách phê duyệt. Khi bạn thu hồi, máy chủ quyết định yêu cầu nào hết hiệu lực và báo lại.',
    'sources.viewer':
      'Người xem không được xem tệp gốc.',
    'route.blocked.owner':
      'Trang đó chỉ dành cho chủ sở hữu.',
    'route.blocked.viewer':
      'Trang đó không dành cho người xem: người xem chỉ đọc sổ sách.',
    'inbox.tab.waitingAll':
      'Đang chờ',
    'inbox.tab.waitingAllCount':
      'Đang chờ ({count})',
    'till.ownerRunHelpNamed':
      'Quầy này ngoài bán hàng còn có thể phê duyệt và ghi sổ. Ai đứng ở màn hình này cũng thao tác dưới tên {name}: hãy đăng xuất trước khi rời quầy.',
    'credentials.draftsFor.title': 'Agent của bạn soạn cho ai',
    'credentials.draftsFor.intro':
      'Mã của agent là của công ty, không phải của một người. Hãy cho biết agent soạn việc cho ai: khi người đó duyệt một yêu cầu của agent là họ tự duyệt việc của mình, điều này bị từ chối khi bắt buộc có người duyệt thứ hai. Đây là lời bạn khai; Pacioli không kiểm tra được.',
    'credentials.draftsFor.warn':
      'Công ty bắt buộc có người duyệt thứ hai, nhưng bạn chưa cho biết agent soạn cho ai. Cho đến khi bạn cho biết, một người có thể duyệt chính những gì họ đã nhờ agent soạn.',
    'credentials.draftsFor.is': 'Agent của bạn soạn cho {who}.',
    'credentials.draftsFor.unset':
      'Chưa cho biết: Pacioli không biết agent của bạn soạn cho ai.',
    'credentials.draftsFor.revoked':
      'Đăng nhập đó đã bị thu hồi {at}: hãy chọn lại.',
    'credentials.draftsFor.owner': 'Bạn (chủ sở hữu)',
    'credentials.draftsFor.ownerInline': 'bạn, chủ sở hữu',
    'credentials.draftsFor.none': 'Không cho biết',
    'credentials.draftsFor.change': 'Đổi',
    'credentials.draftsFor.save': 'Lưu',
    'credentials.draftsFor.saved': 'Từ nay agent của bạn soạn cho {who}.',
    'credentials.draftsFor.cleared':
      'Đã bỏ: Pacioli không biết agent của bạn soạn cho ai.',
    'settings.title': 'Cài đặt',
    // Issue 247 (task st247): Settings' tabs, This device and Active company.
    'settings.tab.device': 'Thiết bị này',
    'settings.tab.company': 'Công ty đang dùng',
    'settings.tab.label': 'Cài đặt cho',
    'settings.intro.owner':
      'Chọn cài đặt cho thiết bị này, hoặc quản lý công ty đang dùng.',
    'settings.intro.device': 'Chọn cài đặt cho thiết bị này.',
    'settings.focusMissed':
      'Cài đặt mà liên kết đó trỏ tới không có cho công ty này. Đây là các cài đặt của công ty.',
    'settings.jump.label': 'Chuyển đến mục',
    'settings.jump.choose': 'Chọn một mục',
    'settings.device.intro':
      'Các lựa chọn này có hiệu lực ngay trên thiết bị này và không thay đổi dữ liệu của công ty.',
    'settings.device.look': 'Giao diện và ngôn ngữ',
    'settings.device.theme.help':
      'Theo thiết bị nghĩa là dùng chế độ sáng hoặc tối của thiết bị này.',
    'settings.device.sidebar': 'Thanh bên',
    'settings.device.sidebar.help':
      'Thanh bên có mở trên màn hình rộng hay không. Trên màn hình nhỏ, nút Menu luôn có sẵn.',
    'settings.device.sidebar.shown': 'Hiện',
    'settings.device.sidebar.hidden': 'Ẩn',
    'settings.device.saved': 'Lưu trên thiết bị này',
    'settings.device.name.label': 'Tên đăng nhập chủ sở hữu đã nhớ',
    'settings.device.name.help':
      'Được điền sẵn khi chủ sở hữu đăng nhập trên thiết bị này. Không thay đổi người đang đăng nhập.',
    'settings.device.name.none': 'Chưa nhớ tên nào',
    'settings.device.name.save': 'Lưu tên',
    'settings.device.name.forget': 'Quên',
    'settings.device.name.saved': 'Đã lưu tên trên thiết bị này.',
    'settings.device.name.forgotten': 'Thiết bị này không còn nhớ tên nào.',
    'settings.device.name.empty': 'Hãy nhập tên cần nhớ, hoặc bấm Quên.',
    'settings.device.name.notKept':
      'Thiết bị này không lưu được, nên thay đổi này sẽ không được nhớ.',
    'settings.device.notices.label': 'Thông báo tiền tệ đã ẩn',
    'settings.device.notices.none':
      'Không có thông báo nào bị ẩn trên thiết bị này.',
    'settings.device.notices.reset': 'Hiện lại thông báo',
    'settings.device.notices.cleared':
      'Các thông báo đã ẩn sẽ hiện lại ở nơi liên quan.',
    'settings.device.notices.notCleared':
      'Thiết bị này không xóa được. Hãy thử lại hoặc tải lại trang.',
    'settings.device.app': 'Ứng dụng',
    'settings.device.version': 'Phiên bản {version}',
    'settings.device.versionUnknown': 'Không rõ phiên bản',
    'settings.device.upToDate': 'Đã cập nhật',
    'settings.device.newer': 'Đã có bản mới.',
    'settings.device.reload': 'Tải lại để cập nhật',
    'settings.device.storage.title':
      'Thiết bị này có thể không nhớ lựa chọn của bạn',
    'settings.device.storage.text':
      'Hiện không dùng được bộ nhớ của thiết bị (cửa sổ riêng tư hoặc bị chặn). Lựa chọn của bạn có hiệu lực trên trang này cho đến khi bạn rời đi hoặc tải lại.',
    'settings.device.reloadAsk.title': 'Tải lại khi còn thay đổi chưa lưu?',
    'settings.device.reloadAsk.text':
      'Một thay đổi trong Công ty đang dùng chưa được lưu. Tải lại sẽ bỏ thay đổi đó.',
    'settings.device.reloadAsk.back': 'Quay lại thay đổi',
    'settings.device.reloadAsk.anyway': 'Vẫn tải lại',
    'settings.device.notices.count.other':
      'Đã ẩn {count} thông báo tiền tệ cho lần đăng nhập của bạn trên thiết bị này.',
    'settings.on': 'Bật',
    'settings.off': 'Tắt',
    'settings.second.title': 'Yêu cầu người duyệt thứ hai',
    'settings.second.what':
      'Khi bật, không ai được tự duyệt chứng từ mình lập trên giao diện duyệt: người khác phải duyệt. Chứng từ do agent lập không bị ảnh hưởng; chúng luôn cần người duyệt.',
    'settings.second.state': 'Hiện tại: {state}',
    'settings.second.switch': 'Cần thêm một người thứ hai duyệt',
    'settings.reason': 'Lý do (bắt buộc, lưu cùng thay đổi)',
    'settings.reasonHelp':
      'Ghi lại là thao tác của người duyệt {name} (Người).',
    'settings.changed':
      'Yêu cầu người duyệt thứ hai hiện là {state} (ghi lại là {id}).',
    'settings.unchanged': 'Không có gì thay đổi: cài đặt đã như vậy.',
    'settings.refused': 'Chưa thay đổi: {message}',
    'settings.confirm.on': 'Bật Yêu cầu người duyệt thứ hai?',
    'settings.confirm.off': 'Tắt Yêu cầu người duyệt thứ hai?',
    'settings.confirm.onWhat':
      'Từ nay không ai được tự duyệt chứng từ mình lập, và một lần tự duyệt trước đó chưa ghi sổ sẽ không được ghi sổ.',
    'settings.confirm.offWhat':
      'Khi đó một người có thể tự duyệt chứng từ mình lập trên giao diện; mỗi quyết định như vậy được ghi là tự duyệt.',
    'settings.confirm.send': 'Đồng ý, thay đổi',
    'settings.log.title': 'Thao tác của người duyệt',
    'settings.log.empty': 'Chưa có thay đổi.',
    'settings.log.keyReplaced': 'Đã thay mã người duyệt: {from} → {to}',
    'settings.log.keyReplacedReason':
      'Pacioli đã khởi động với một mã người duyệt khác. Các yêu cầu đã được duyệt bằng mã trước đây sẽ không ghi sổ cho đến khi được xin duyệt lại và được phê duyệt.',
    'settings.log.id': 'Mã',
    'settings.log.at': 'Thời điểm',
    'settings.log.who': 'Người thực hiện',
    'settings.log.reason': 'Lý do',
    'settings.log.change': 'Thay đổi',
    // #35 in #11's steps: a closed period, a batch post that stopped.
    'own.refused.periodLocked':
      'Sổ sách đã khóa đến hết ngày {lockDate}; chứng từ này ghi ngày {date}. Không thể duyệt hay ghi sổ trừ khi người duyệt mở lại kỳ. Chưa có gì được duyệt hay ghi sổ.',
    'own.refused.periodLockedPlain':
      'Chứng từ này ghi ngày trong kỳ đã khóa. Không thể duyệt hay ghi sổ trừ khi người duyệt mở lại kỳ. Chưa có gì được duyệt hay ghi sổ.',
    'own.batchStopped':
      'Chưa ghi sổ hết. Số chứng từ đã ghi sổ: {posted}. Dừng ở {doc}: {reason}',
    // v0.3 (r14): month end (#35), quotes (#12), prices and units (#14, #17).
    'nav.monthEnd': 'Khóa sổ cuối kỳ',
    'nav.quotes': 'Báo giá',
    'nav.prices': 'Bảng giá & đơn vị',
    // Task hm6 (G3 area 6): Home on its template.
    'home.intro': '{country} · {currency} · năm tài chính {from} đến {to}',
    'home.approval.oneTitle': '1 yêu cầu chờ duyệt',
    'home.approval.oneDetail': '{what} cho {who}, gửi lúc {when}.',
    'home.approval.oneDetailNoParty': '{what}, gửi lúc {when}.',
    'home.approval.oldestDetail': 'Cũ nhất: {what} cho {who}, gửi lúc {when}.',
    'home.approval.oldestDetailNoParty': 'Cũ nhất: {what}, gửi lúc {when}.',
    'home.approval.review': 'Xem và duyệt',
    'home.approval.reviewAll': 'Xem các yêu cầu',
    'home.approval.waitedToday': 'Hôm nay',
    'home.approval.writtenOff':
      'Số nợ được thanh toán là {settled}, trong đó xóa nợ {writtenOff}.',
    'home.approval.oldestUnit': 'yêu cầu cũ nhất đã chờ',
    'home.approval.askedUnit': 'yêu cầu cũ nhất được gửi',
    'home.approval.failed':
      'Pacioli chưa đọc được những gì đang chờ bạn duyệt. Không có gì bị thay đổi.',
    'home.approval.documents.other': 'chứng từ',
    'home.approval.waited.other': '{count} ngày',
    'home.approval.changedAtLeast':
      'Trong đó ít nhất {count} yêu cầu đã thay đổi từ khi xin duyệt.',
    'home.approval.changed.other':
      'Trong đó {count} yêu cầu đã thay đổi từ khi xin duyệt.',
    'home.close.title': 'Khoá sổ {month}',
    'home.close.ready': '{month} đã sẵn sàng khoá sổ',
    'home.close.open': 'Còn mở: {what}.',
    'home.close.readyDetail':
      'Không còn gì mở: không còn bản nháp, yêu cầu duyệt hay dòng ngân hàng.',
    'home.close.behind': '{month} đã kết thúc hơn một tháng trước.',
    'home.close.action': 'Mở khoá sổ cuối kỳ',
    'home.close.item.trialBalance': 'bảng cân đối thử chưa cân',
    'home.close.item.trialBalance.owner': 'sổ chưa khớp',
    'home.close.unit.other': 'việc còn mở',
    'home.close.item.drafts.other': '{count} bản nháp chưa ghi sổ',
    'home.close.item.approvals.other': '{count} yêu cầu chưa duyệt',
    'home.close.item.bank.other': '{count} dòng ngân hàng chưa khớp',
    'home.return.today': 'Hạn nộp là hôm nay.',
    'home.return.unit': 'hạn nộp',
    'home.return.action': 'Mở tờ khai',
    'home.return.inDays.other': 'Còn {count} ngày.',
    'home.threshold.title': 'Ngưỡng hoá đơn điện tử',
    'home.threshold.ofUnit': 'của 1 tỷ đồng',
    'home.threshold.crossedUnit': 'vượt ngưỡng',
    'home.overdue.action': 'Xem ai còn nợ',
    'home.overdue.title.other': '{count} khách hàng quá hạn',
    'home.overdue.oldest.other': 'Cũ nhất: {invoice}, quá hạn {count} ngày.',
    'home.agent.title': 'Kết nối agent của bạn',
    'home.agent.detail':
      'Agent ghi hoá đơn bán, hoá đơn mua và dòng ngân hàng. Không gì được ghi sổ cho đến khi bạn duyệt.',
    'home.agent.action': 'Kết nối',
    'home.uncheckedLine': 'Pacioli chưa kiểm tra được {what}.',
    'home.unchecked.close': 'khoá sổ cuối kỳ',
    'home.unchecked.overdue': 'hoá đơn quá hạn',
    'home.unchecked.household': 'tờ khai của hộ',
    'home.band.closed': 'Sổ đã khoá',
    'home.band.to': 'Đến {date}',
    'home.band.notYet': 'Chưa',
    'home.band.stillOpen': '{month} còn mở',
    'home.band.upToDate': 'Đã cập nhật',
    'home.band.booksStart': 'Sổ bắt đầu từ {date}',
    'home.band.bank': 'Đã đối chiếu ngân hàng',
    'home.band.bankLink': 'Ngân hàng',
    'home.band.noStatement': 'Chưa có sao kê ngân hàng',
    'home.band.differs': '{account}: sao kê và sổ sách lệch nhau',
    'home.band.differsMany.other':
      '{count} tài khoản: sao kê và sổ sách lệch nhau',
    'home.band.linesOpen.other': '{count} dòng ngân hàng cần khớp',
    'home.band.accounts.other': '{count} tài khoản',
    'home.band.return': 'Tờ khai tiếp theo',
    'home.band.due': 'Hạn {date}',
    'home.band.agent': 'Agent của bạn',
    'home.band.lastRecorded': 'Ghi gần nhất {when}',
    'home.band.notConnected': 'Chưa kết nối',
    'home.band.nothingYet': 'Chưa ghi gì',
    'home.band.connectAbove': 'Kết nối ở mục Cần bạn',
    'home.band.activity': 'Hoạt động của agent',
    'home.year.title': 'Từ đầu năm đến nay',
    'home.year.income': 'Doanh thu',
    'home.year.expense': 'Chi phí',
    'home.year.net': 'Lợi nhuận ròng',
    'home.year.cash': 'Tiền gửi ngân hàng',
    'home.year.thisMonth': 'Tháng này:',
    'home.year.openBook': 'Mở {book}',
    'home.year.booksDiffer': 'Tổng trên sổ có thể khác các số này: mẫu sổ không ghi một số khoản doanh thu hoặc chi phí.',
    'home.year.noExpenseBook': 'Bạn không phải lập sổ chi phí, nên chi phí và lợi nhuận không có sổ để mở.',
    'home.year.openPl': 'Xem chi tiết các số này ở Kết quả kinh doanh',
    'home.year.toDate': 'Từ đầu năm',
    'home.year.noLoss': 'Không tháng nào lỗ',
    'home.year.lossMonths.other': '{count} tháng lỗ',
    'home.year.cashNote.other': 'Theo sổ hôm nay, {count} tài khoản',
    'home.monthEnd': 'Khóa sổ cuối kỳ',
    'docPage.fromQuote': 'Lập từ báo giá',
    'settings.log.more': 'Xem cũ hơn',
    'close.title': 'Khóa sổ cuối kỳ',
    'close.intro':
      'Kiểm tra những gì còn dở dang trong kỳ, rồi khóa sổ đến ngày cuối kỳ. Không chứng từ nào ghi ngày từ ngày khóa trở về trước được ghi sổ hay hủy, cho đến khi người duyệt mở lại.',
    'close.lockedTo': 'Sổ sách đã khóa đến hết ngày {date}.',
    'close.notLocked': 'Chưa khóa sổ kỳ nào.',
    'close.lastChange': 'Thay đổi gần nhất bởi {who} lúc {at}: {reason}',
    'close.controlFindings': 'Phát hiện kiểm soát đang mở: {count} ({kinds}). Chúng không ngăn việc khóa sổ.',
    'close.controlFindingsLink': 'Rà soát',
    'close.check.title': 'Trước khi khóa: những gì còn dở dang',
    'close.ready':
      'Sẵn sàng khóa {from} – {to}: không còn gì dở dang, bảng cân đối số phát sinh cân.',
    'close.ready.owner': 'Sẵn sàng khóa {from} – {to}: không còn gì dở dang, sổ đã khớp.',
    'close.readyReview':
      'Kiểm tra trước khi khóa {from} – {to} đã đạt: không còn gì dở dang, bảng cân đối số phát sinh cân. Hãy xem lưu ý bên dưới trước khi khóa.',
    'close.readyReview.owner':
      'Kiểm tra trước khi khóa {from} – {to} đã đạt: không còn gì dở dang. Hãy đọc lưu ý bên dưới trước khi khóa.',
    'close.notReady': 'Chưa sẵn sàng khóa {from} – {to}. Còn dở dang: {count}.',
    // v121 (issue 124): what the period's statements leave out, apart from ready.
    'close.leftOut.higher':
      '{form} không tính tài khoản {account}, {amount} trong kỳ, nên lợi nhuận cao hơn {amount} so với doanh thu trừ chi phí trên sổ, và không khớp với vốn chủ sở hữu trên {position}. Hãy phân bổ hoặc kết chuyển tài khoản {account} trước khi dựa vào số lợi nhuận.',
    'close.leftOut.lower':
      '{form} không tính tài khoản {account}, {amount} trong kỳ, nên lợi nhuận thấp hơn {amount} so với doanh thu trừ chi phí trên sổ, và không khớp với vốn chủ sở hữu trên {position}. Hãy phân bổ hoặc kết chuyển tài khoản {account} trước khi dựa vào số lợi nhuận.',
    'close.leftOut.position':
      '{form} không tính tài khoản {account}, số dư {amount} tại ngày {date}, nên các chỉ tiêu tổng không bao gồm số này. Hãy kết chuyển hoặc xử lý số dư trước khi dựa vào báo cáo.',
    'close.openingStock.twice':
      'Hàng tồn kho đầu kỳ trị giá {amount} đang bị tính hai lần: đã có trong số dư đầu kỳ và cũng đã được nhập kho theo từng mặt hàng. Hãy yêu cầu agent soạn bút toán loại phần tính trùng.',
    'close.openingStock.changed':
      'Hàng tồn kho đầu kỳ đã thay đổi sau khi {entries} loại phần tính trùng, nên giá trị hàng tồn kho trên sổ không khớp với từng mặt hàng. Hãy yêu cầu agent hủy {entries} và soạn lại.',
    'close.openingStock.first':
      'Cần xử lý xong việc này trước khi khóa sổ ngày {date}.',
    'close.openingStock.reopen':
      'Ngày {date} đã khóa sổ (sổ đã khóa đến {lock}), nên cần mở lại sổ trước.',
    'close.openingStock.waiting':
      'Hàng tồn kho đầu kỳ trị giá {amount} còn bị tính hai lần cho đến khi {entries} được ghi sổ. Bút toán này đang chờ duyệt hoặc ghi sổ.',
    'close.leftOut.unread': 'Không đọc được {form} cho kỳ này: {message}',
    'close.item.drafts': 'Chứng từ nháp chưa ghi sổ: {count}',
    'close.item.drafts.ok': 'Không còn chứng từ nháp chưa ghi sổ.',
    'close.item.approvals': 'Yêu cầu duyệt chưa xong: {count}',
    'close.item.approvals.ok': 'Không còn yêu cầu duyệt chưa xong.',
    'close.item.bank': 'Dòng sao kê ngân hàng chưa đối chiếu: {count}',
    'close.item.bank.ok': 'Mọi dòng sao kê ngân hàng đã được đối chiếu.',
    'close.item.trialBalance': 'Bảng cân đối số phát sinh không cân.',
    'close.item.trialBalance.owner': 'Sổ chưa khớp. Hãy cho kế toán xem.',
    'close.item.trialBalance.ok': 'Bảng cân đối số phát sinh cân.',
    'close.item.trialBalance.ok.owner': 'Sổ đã khớp.',
    'close.item.yearStart': 'Kết quả năm trước trên tài khoản 4211 chưa đúng.',
    'close.item.yearStart.owner': 'Lợi nhuận năm trước chưa được chuyển sang đúng.',
    'close.item.unnamed': 'Còn một điểm khác chưa đúng. Hãy nhờ agent kiểm tra tháng này và cho biết lý do.',
    'close.yearStart.title': 'Kết quả năm trước trên tài khoản 4211 (lợi nhuận sau thuế chưa phân phối năm trước) chưa đúng',
    'close.yearStart.askTitle': 'Bút toán giữa tài khoản 4212 và 4211 cần hỏi kế toán',
    'close.yearStart.loss': 'khoản lỗ {amount}',
    'close.yearStart.moved': 'Đầu năm, ngày {date}, {entries} đã chuyển {moved} từ 4212 sang 4211.',
    'close.yearStart.own': 'Khoản này cũng đã bù trừ cho bút toán đầu năm của một năm khác; tính riêng bút toán đầu năm này, số đã chuyển là {own}.',
    'close.yearStart.right': 'Số đúng là {right}.',
    'close.yearStart.missing': 'Đầu năm, ngày {date}, kết quả năm trước là {right} chưa được chuyển từ 4212 sang 4211.',
    'close.yearStart.back': 'Cần chuyển {amount} trở lại 4212.',
    'close.yearStart.more': 'Còn phải chuyển {amount} sang 4211.',
    'close.yearStart.sinceEntry': 'Sau kỳ này, {entries} đã sửa lại cho đúng, nên không cần sửa gì trong sổ nữa. Chỉ có cách chia giữa 4211 và 4212 là sai, không phải lợi nhuận. Nếu bạn đã nộp báo cáo tình hình tài chính của kỳ này, hãy hỏi kế toán.',
    'close.yearStart.sinceLater': 'Bút toán đầu năm của một năm sau đã sửa lại cho đúng: hãy giữ nguyên các bút toán. Chỉ có cách chia giữa 4211 và 4212 là sai, không phải lợi nhuận. Nếu bạn đã nộp báo cáo tình hình tài chính của kỳ này, hãy hỏi kế toán.',
    'close.yearStart.ask': '{entries} chuyển một khoản giữa 4212 và 4211 trong năm bắt đầu từ {date}. Pacioli không biết đó có phải là kết quả năm trước hay không. Hãy hỏi kế toán.',
    'close.yearStart.byMoved': 'Sau kỳ này, {entries} đã chuyển {amount} từ 4212 sang 4211.',
    'close.yearStart.moreLoss': 'Còn phải chuyển khoản lỗ {amount} sang 4211.',
    'close.yearStart.backLoss': 'Cần chuyển khoản lỗ {amount} trở lại 4212.',
    'close.yearStart.filed': 'Nếu báo cáo tài chính của năm bắt đầu từ ngày {dates} đã nộp, hãy hỏi kế toán trước: việc sửa có thể thuộc về năm phát hiện sai sót.',
    'close.yearStart.do': 'Nếu chưa nộp, hãy nhờ agent lập bút toán đầu năm ngày {dates}. Bút toán chỉ chuyển phần còn thiếu hoặc phần thừa. Sau đó bạn phê duyệt.',
    'close.yearStart.locked': 'Sổ đã khóa đến {lock}: phải mở lại sổ trước.',
    'home.close.item.yearStart': 'kết quả năm trước trên 4211 chưa đúng',
    'home.close.item.yearStart.owner': 'lợi nhuận năm trước chưa được chuyển sang đúng',
    'home.close.item.unnamed': 'một điểm cần kiểm tra với agent',
    'home.close.review': '{month}: đã qua các bước kiểm tra trước khi khóa',
    'home.close.reviewDetail': 'Không còn gì dở dang. Hãy đọc lưu ý trên trang Khóa sổ cuối kỳ trước khi khóa.',
    'close.needsReview': 'Cần xem lại trước khi khóa {from} – {to}. Cần xem lại: {count}.',
    'close.reviewSince': 'Xem lại',
    'close.item.yearStartSince': 'Kết quả năm trước trên tài khoản 4211 chưa đúng trong kỳ này, về sau đã được sửa.',
    'close.item.yearStartSince.owner': 'Lợi nhuận năm trước chưa được chuyển sang đúng, về sau đã được sửa.',
    'close.yearStart.sinceTitle': 'Trong kỳ này, kết quả năm trước trên tài khoản 4211 (lợi nhuận sau thuế chưa phân phối năm trước) chưa đúng. Về sau đã được sửa.',
    'close.yearStart.mayClose': 'Nếu đã kiểm tra số liệu của kỳ này, bạn có thể chọn “{action}”.',
    'close.confirm.since': 'Trong kỳ này, kết quả năm trước trên tài khoản 4211 chưa đúng. Về sau đã được sửa, nên không còn gì dở dang.',
    'home.close.unitReview': 'việc cần xem lại',
    'home.close.toReview': 'Cần xem lại: {what}.',
    'home.close.item.yearStartSince': 'kết quả năm trước trên 4211, về sau đã được sửa',
    'home.close.item.yearStartSince.owner': 'lợi nhuận năm trước, về sau đã được sửa',
    'close.drafts': 'Chứng từ nháp ghi ngày trong kỳ: {count}',
    'close.approvals': 'Yêu cầu duyệt chưa xong của kỳ: {count}',
    'close.batchInPeriod': 'chứng từ trong kỳ: {count}',
    'close.bank': 'Dòng sao kê chưa đối chiếu: {count}',
    'close.col.document': 'Chứng từ',
    'close.col.description': 'Diễn giải',
    'close.openBank': 'Mở trang ngân hàng',
    'close.tbBalanced': 'Bảng cân đối số phát sinh của kỳ cân.',
    'close.tbNotBalanced': 'Bảng cân đối số phát sinh của kỳ không cân.',
    'close.tbNotBalanced.owner': 'Sổ của kỳ này chưa khớp.',
    'close.openTb': 'Mở bảng cân đối số phát sinh',
    'close.tbSplit': 'Số dư Nợ đầu kỳ {opening}, phát sinh Nợ trong kỳ {period}, số dư Nợ cuối kỳ {closing}.',
    'close.tbOpeningIncludes': 'Như trên bảng cân đối số phát sinh, số dư đầu kỳ gồm bút toán số dư đầu kỳ mở sổ:',
    // Issue 186: balances in another currency at no revaluation's rate.
    'close.equityOut': 'Vốn bị tính ngoài vốn chủ sở hữu vào cuối kỳ: {count}',
    'close.equityOutLink': 'Xem trên Bảng cân đối kế toán',
    'lateBills.title': 'Số hóa đơn có một phần nằm sai năm trong chi phí: {count}. Bạn vẫn làm tiếp được, nhưng hãy sửa trước khi nộp tờ khai của một trong hai năm.',
    'close.heldVat.title': 'Số hóa đơn có thuế GTGT chờ thanh toán đã bị chuyển sai khi thanh toán: {count}. Bạn vẫn làm tiếp được.',
    'close.heldVat.row': '{invoice}: các lần thanh toán và bút toán đã chuyển {moved} thuế GTGT từ {held} sang {account}, nhưng số đúng là {right}. Bút toán, nếu cần: {amount}, Nợ {debit}, Có {credit}.',
    'close.heldVat.first': 'Nếu trước đây đã có bút toán điều chỉnh việc này mà không liên kết với hóa đơn, hãy hủy bút toán đó trước. Nếu tháng của bút toán đó đã khóa, kế toán ghi một bút toán đảo lại, cũng không liên kết.',
    'close.heldVat.again': 'Sau đó hủy lần thanh toán cuối cùng của hóa đơn, hoặc bút toán đã thanh toán hóa đơn, rồi nhập lại với cùng ngày và cùng số tiền.',
    'close.heldVat.entry': 'Nếu tháng đã khóa, báo cáo tài chính của năm đó đã nộp hoặc khoản thanh toán đã khớp với ngân hàng, thì kế toán ghi bút toán nêu trên thay vào đó: một bút toán riêng, có liên kết với hóa đơn. Nếu không liên kết, tờ khai thuế GTGT có thể tính sai số thuế này.',
    'wrongAmounts.title': 'Số mục có thuế GTGT hoặc chiết khấu của hóa đơn mua hàng nằm sai chỗ trong sổ, hoặc chưa kiểm tra được: {count}. Bạn vẫn làm tiếp được.',
    'close.noSchedule': 'Số tài khoản có số dư trả trước hoặc nhận trước nhưng chưa có lịch phân bổ: {count}. Bạn vẫn có thể khóa sổ tháng.',
    'close.noScheduleLink': 'Xem các tài khoản',
    'close.rates.title': 'Số dư ngoại tệ cần kiểm tra: {count}',
    'close.rates.see': 'Xem danh sách',
    'close.rates.help': 'Không tìm thấy bút toán đánh giá lại ngày {date} cho các số dư này, hoặc chúng đã thay đổi sau bút toán đó. Nếu tỷ giá không thay đổi thì không cần làm gì. Nếu có, hãy nhờ agent của bạn đánh giá lại.',
    'close.rates.owes': '{amount} còn nợ',
    'close.rates.locked': 'Sổ đã khóa đến hết ngày {lock}, nên hiện không thể ghi sổ bút toán nào ngày {date}.',
    'close.rates.helpLocked': 'Không tìm thấy bút toán đánh giá lại ngày {date} cho các số dư này, hoặc chúng đã thay đổi sau bút toán đó. Nếu tỷ giá không thay đổi thì không cần làm gì. Nếu có, hãy mở lại sổ về một ngày trước {date} ở cuối trang này, rồi nhờ agent của bạn đánh giá lại.',
    'close.rates.helpAskOwner': 'Không tìm thấy bút toán đánh giá lại ngày {date} cho các số dư này, hoặc chúng đã thay đổi sau bút toán đó. Nếu tỷ giá không thay đổi thì không cần làm gì. Nếu có, hãy đề nghị chủ sở hữu mở lại sổ về một ngày trước {date}, rồi nhờ agent của bạn đánh giá lại.',
    'close.rates.ownerCanClose': 'Chủ sở hữu vẫn có thể khóa sổ kỳ này.',
    'close.rates.closingAgain': 'Bút toán kết chuyển của năm đã ghi sổ. Sau khi đánh giá lại, hãy nhờ agent của bạn lập lại bút toán kết chuyển để kết chuyển cả phần lãi hoặc lỗ tỷ giá.',
    'close.rates.canClose': 'Bạn vẫn có thể khóa sổ kỳ này.',
    'close.rates.accounts': 'Tài khoản ({count})',
    'close.rates.invoices': 'Hóa đơn chưa thanh toán ({count})',
    'close.rates.balance': 'Số dư',
    'close.rates.inBooks': 'Trên sổ sách',
    'close.rates.revaluation': 'Đánh giá lại',
    'close.rates.noneFound': 'Không tìm thấy',
    'close.rates.changedSince': 'Đã thay đổi sau',
    'close.rates.owed': 'Còn phải thanh toán',
    'close.rates.showAll': 'Xem tất cả ({count})',
    'close.yearEnd':
      '{date} là ngày cuối năm tài chính. Bút toán kết chuyển đã ghi sổ: {posted}. Bút toán kết chuyển còn nháp: {drafts}.',
    'close.yearEndFirst': '{end} là ngày cuối cùng của năm tài chính đầu tiên, {start} – {end}. Bút toán kết chuyển đã ghi sổ: {posted}. Bút toán kết chuyển còn nháp: {drafts}.',
    'close.change.title': 'Khóa hoặc mở lại sổ',
    'close.reason': 'Lý do (bắt buộc, ghi vào nhật ký kiểm toán)',
    'close.reasonHelp':
      'Ghi kèm tên bạn ({name}, Người). Mở lại cần ít nhất 10 ký tự.',
    'close.closeTo': 'Khóa sổ đến hết ngày {date}',
    'close.alreadyClosed': 'Kỳ này đã khóa (sổ đã khóa đến hết ngày {date}).',
    'close.reopen.title': 'Mở lại sổ',
    'close.reopen.what':
      'Lùi ngày khóa sổ, hoặc bỏ khóa. Chứng từ ghi ngày sau ngày mới có thể được ghi sổ hoặc hủy trở lại.',
    'close.reopen.to': 'Khóa đến (ngày sớm hơn)',
    'close.reopen.remove': 'Bỏ khóa sổ',
    'close.reopen.send': 'Mở lại…',
    'close.issue.reason': 'Nhập lý do.',
    'close.issue.reopenReason': 'Mở lại cần lý do ít nhất 10 ký tự.',
    'close.issue.reopenDate': 'Chọn ngày sớm hơn, hoặc bỏ khóa.',
    'close.issue.notEarlier': 'Để mở lại, ngày phải trước ngày khóa hiện tại.',
    'close.confirm.closeTitle': 'Khóa sổ đến hết ngày {date}?',
    'close.confirm.closeWhat':
      'Không chứng từ nào ghi ngày từ {date} trở về trước, trong kỳ này hay kỳ trước, được ghi sổ hay hủy cho đến khi người duyệt mở lại.',
    'close.confirm.stillOpen':
      'Còn dở dang trong kỳ: {count}. Sau khi khóa, các chứng từ nháp và yêu cầu duyệt đó không thể ghi sổ cho đến khi mở lại.',
    'close.confirm.openList': 'Những việc còn dở dang:',
    'close.reviewOpen.other': 'Xem {count} việc còn dở dang',
    'close.closeAnyway': 'Vẫn khóa sổ…',
    'close.confirm.closeSend': 'Có, khóa sổ',
    'close.confirm.moveTitle': 'Mở lại: chỉ khóa đến hết ngày {date}?',
    'close.confirm.moveWhat':
      'Chứng từ ghi ngày sau {date} đến {lock} có thể được ghi sổ hoặc hủy trở lại.',
    'close.confirm.removeTitle': 'Bỏ khóa sổ?',
    'close.confirm.removeWhat':
      'Không kỳ nào còn khóa: chứng từ ghi ngày đến {lock} có thể được ghi sổ hoặc hủy trở lại.',
    'close.confirm.reopenSend': 'Có, mở lại',
    'close.done.closed': 'Sổ sách đã khóa đến hết ngày {date}.',
    'close.done.moved': 'Đã mở lại: sổ sách giờ chỉ khóa đến hết ngày {date}.',
    'close.done.removed': 'Đã mở lại: hiện không kỳ nào bị khóa.',
    'close.done.unchanged': 'Không có thay đổi: sổ đã khóa như vậy.',
    'close.refused': 'Không thay đổi: {message}',
    'close.historyCount.other': '{count} lần thay đổi',
    'close.history.title': 'Lịch sử khóa và mở lại sổ',
    'close.history.empty': 'Sổ chưa từng được khóa.',
    'close.history.change': 'Thay đổi',
    'close.history.lock': 'Khóa: {before} → {after}',
    'close.history.reopen': 'Mở lại: {before} → {after}',
    'close.history.none': 'không khóa',
    'quotes.title': 'Báo giá',
    'quotes.intro':
      'Báo giá bán hàng, mới nhất trước, kèm các hóa đơn và đơn hàng lập từ mỗi báo giá. Báo giá không bao giờ ghi sổ.',
    'quotes.filter.all': 'Tất cả',
    // #75 task 75 v2: open, nothing made from it (no invoice, no order).
    'quotes.filter.open': 'Đang mở',
    'quotes.filter.notInvoiced': 'Chưa lập hóa đơn',
    'quotes.filter.invoiced': 'Đã lập hóa đơn',
    'quotes.empty': 'Không có báo giá nào.',
    'quotes.col.quote': 'Báo giá',
    'quotes.col.customer': 'Khách hàng',
    'quotes.col.total': 'Tổng cộng',
    'quotes.col.invoices': 'Hóa đơn và đơn hàng',
    // #75 task 75 v2: no invoice and no order made from it.
    'quotes.nothingYet': 'Chưa có',
    'quotes.ordered': 'Đã đặt hàng:',
    // #75 task 75 v2 (lead): the order it became is still a draft.
    'quotes.orderDrafted': 'Đã lập nháp đơn hàng:',
    'quotes.orderedMore.other': 'và {count} đơn khác',
    'quotes.truncated': 'Đang hiển thị các báo giá mới nhất: {count}.',
    'quotes.count.other': '{count} báo giá',
    'quotes.back': 'Tất cả báo giá',
    'quotes.heading': 'Báo giá',
    'quotes.neverPosts':
      'Báo giá không bao giờ ghi sổ: không có duyệt và không có bút toán. Hóa đơn lập từ báo giá được duyệt và ghi sổ như mọi hóa đơn.',
    'quotes.priceList': 'Bảng giá',
    'quotes.terms': 'Điều khoản',
    'quotes.invoicesTitle': 'Hóa đơn lập từ báo giá này',
    'quotes.noInvoices': 'Chưa có.',
    'quotes.ordersTitle': 'Đơn hàng lập từ báo giá này',
    'quotes.noOrders': 'Chưa có.',
    'prices.title': 'Bảng giá & đơn vị',
    'prices.intro':
      'Bảng giá cung cấp đơn giá cho dòng khi agent lập nháp; đơn vị cho phép nhập dòng theo thùng, lốc hoặc đơn vị khác và lưu theo đơn vị tồn kho của mặt hàng. Ở đây chỉ để xem.',
    'prices.tab.prices': 'Bảng giá',
    'prices.tab.units': 'Đơn vị',
    'prices.empty': 'Chưa có bảng giá.',
    'prices.col.list': 'Bảng giá',
    'prices.col.for': 'Dùng cho',
    'prices.col.rates': 'Số đơn giá',
    'prices.col.state': 'Trạng thái',
    'prices.for.Sales': 'Bán hàng',
    'prices.for.Purchases': 'Mua hàng',
    'prices.for.Both': 'Bán và mua',
    'prices.enabled': 'Đang dùng',
    'prices.disabled': 'Ngừng dùng',
    'prices.back': '← Bảng giá & đơn vị',
    'prices.noRates': 'Bảng giá này chưa có đơn giá.',
    'prices.rateCount.other': '{count} đơn giá',
    'units.title': 'Đơn vị',
    'units.col.unit': 'Đơn vị',
    'units.col.quantities': 'Số lượng',
    'units.whole': 'Chỉ số nguyên',
    'units.fractions': 'Cho phép số lẻ',
    'units.conversions': 'Quy đổi theo mặt hàng',
    'units.noConversions': 'Chưa mặt hàng nào có đơn vị khác.',
    'units.col.conversion': 'Quy đổi',
    'units.factor': '1 {unit} = {factor} {stockUnit}',
    'units.how':
      'Dòng nhập theo đơn vị khác được lưu và ghi sổ theo đơn vị tồn kho của mặt hàng: số lượng × hệ số, đơn giá ÷ hệ số.',
    'unit.line': '{quantity} {unit} giá {rate}',
    'unit.asEntered': 'Như đã nhập: {entered} ({stock})',
    'unit.asEnteredUnsigned':
      'Như đã nhập, không thuộc nội dung đã ký: {entered} ({stock})',
    'unit.stock': '= {quantity} {unit}',
    'unit.stockRate': '= {rate} mỗi {unit}',
    // r15: cash flow, equity, statutory forms, tax templates, contacts and leads.
    'nav.reports': 'Báo cáo',
    'nav.lists': 'Danh mục',
    'nav.cashFlow': 'Lưu chuyển tiền tệ',
    'nav.changesInEquity': 'Biến động vốn chủ sở hữu',
    'nav.statutoryForms': 'Mẫu báo cáo theo quy định',
    'nav.taxTemplates': 'Mẫu thuế',
    'nav.contacts': 'Liên hệ & khách tiềm năng',
    'docPage.contacts': 'Liên hệ của {party}',
    // Issue 239 round 4: the cash bridge tab and the drivers page.
    'bridge.word.depreciation.up': "cộng lại khấu hao {amount}",
    'bridge.word.depreciation.down': "trừ lại khấu hao {amount}",
    'bridge.word.provisions.up': "cộng lại dự phòng {amount}",
    'bridge.word.provisions.down': "hoàn nhập dự phòng {amount}",
    'bridge.word.unrealisedExchange.up': "cộng lại lỗ tỷ giá chưa thực hiện {amount}",
    'bridge.word.unrealisedExchange.down': "trừ lãi tỷ giá chưa thực hiện {amount}",
    'bridge.word.unrealisedExchangeOnCash.up': "cộng lại lỗ tỷ giá chưa thực hiện trên tiền {amount}",
    'bridge.word.unrealisedExchangeOnCash.down': "trừ lãi tỷ giá chưa thực hiện trên tiền {amount}",
    'bridge.word.realisedExchange.up': "cộng lại lỗ tỷ giá của khoản vay, đầu tư {amount}",
    'bridge.word.realisedExchange.down': "trừ lãi tỷ giá của khoản vay, đầu tư {amount}",
    'bridge.word.realisedExchangeOnCash.up': "cộng lại lỗ tỷ giá đã thực hiện trên tiền {amount}",
    'bridge.word.realisedExchangeOnCash.down': "trừ lãi tỷ giá đã thực hiện trên tiền {amount}",
    'bridge.word.disposalGainLoss.up': "cộng lại lỗ thanh lý tài sản {amount}",
    'bridge.word.disposalGainLoss.down': "trừ lãi thanh lý tài sản {amount}",
    'bridge.word.restrictedLongLivedContributions.up': "cộng lại tài trợ cho tài sản dài hạn {amount}",
    'bridge.word.restrictedLongLivedContributions.down': "chuyển tài trợ cho tài sản dài hạn sang hoạt động tài chính {amount}",
    'bridge.word.receivables.up': "khách hàng trả bớt nợ {amount}",
    'bridge.word.receivables.down': "khách hàng nợ thêm {amount}",
    'bridge.word.otherReceivables.up': "phải thu khác và tạm ứng giảm {amount}",
    'bridge.word.otherReceivables.down': "phải thu khác và tạm ứng tăng {amount}",
    'bridge.word.inventories.up': "hàng tồn kho giảm {amount}",
    'bridge.word.inventories.down': "hàng tồn kho tăng {amount}",
    'bridge.word.prepaid.up': "chi phí trả trước giảm {amount}",
    'bridge.word.prepaid.down': "chi phí trả trước tăng {amount}",
    'bridge.word.payables.up': "nhà cung cấp chờ thêm {amount}",
    'bridge.word.payables.down': "trả bớt nợ nhà cung cấp {amount}",
    'bridge.word.taxes.up': "thuế phải nộp tăng {amount}",
    'bridge.word.taxes.down': "thuế phải nộp giảm {amount}",
    'bridge.word.employees.up': "nợ người lao động tăng {amount}",
    'bridge.word.employees.down': "trả bớt nợ người lao động {amount}",
    'bridge.word.accruals.up': "chi phí phải trả tăng {amount}",
    'bridge.word.accruals.down': "chi phí phải trả giảm {amount}",
    'bridge.word.otherPayables.up': "phải trả khác tăng {amount}",
    'bridge.word.otherPayables.down': "phải trả khác giảm {amount}",
    'bridge.word.temporary.up': "tài khoản số dư đầu kỳ tạm cộng {amount}",
    'bridge.word.temporary.down': "tài khoản số dư đầu kỳ tạm trừ {amount}",
    'bridge.word.fixedAssets.up': "tiền thu lại từ tài sản cố định {amount}",
    'bridge.word.fixedAssets.down': "mua tài sản cố định {amount}",
    'bridge.word.fixedAssetDisposals.up': "thu thanh lý tài sản {amount}",
    'bridge.word.fixedAssetDisposals.down': "chi thanh lý tài sản {amount}",
    'bridge.word.investments.up': "thu hồi đầu tư {amount}",
    'bridge.word.investments.down': "đầu tư thêm {amount}",
    'bridge.word.loansGiven.up': "thu hồi cho vay {amount}",
    'bridge.word.loansGiven.down': "cho vay {amount}",
    'bridge.word.restrictedLongLivedReceipts.up': "nhận tài trợ cho tài sản dài hạn {amount}",
    'bridge.word.restrictedLongLivedReceipts.down': "hoàn trả tài trợ cho tài sản dài hạn {amount}",
    'bridge.word.borrowings.up': "vay thêm {amount}",
    'bridge.word.borrowings.down': "trả nợ vay {amount}",
    'bridge.word.ownerContributions.up': "chủ sở hữu góp thêm {amount}",
    'bridge.word.ownerContributions.down': "trả lại vốn góp {amount}",
    'bridge.word.distributions.up': "hoàn lại phần đã chia {amount}",
    'bridge.word.distributions.down': "chủ sở hữu rút {amount}",
    'bridge.word.otherEquity.up': "biến động vốn chủ khác mang vào {amount}",
    'bridge.word.otherEquity.down': "biến động vốn chủ khác lấy đi {amount}",
    'bridge.word.exchangeEffect.up': "tỷ giá làm tiền tăng {amount}",
    'bridge.word.exchangeEffect.down': "tỷ giá làm tiền giảm {amount}",
    'nav.why': "Vì sao số liệu thay đổi",
    'why.title': "Vì sao {subject} thay đổi?",
    'why.subject.totalIncome': "Doanh thu",
    'why.subject.totalExpense': "Chi phí",
    'why.subject.netProfit': "Lợi nhuận",
    'why.name.from': "{subject} từ {party}",
    'why.name.for': "{subject} của {party}",
    'why.against.budget': "so với ngân sách",
    'why.against.previousYear': "so với cùng kỳ năm trước",
    'why.against.month': 'so với {month}',
    'why.against.previousPeriod': "so với kỳ trước",
    'why.word.new': "mới",
    'why.word.favourable': "thuận lợi",
    'why.word.unfavourable': "bất lợi",
    'why.flag.new': "(mới)",
    'why.flag.gone': "(không còn)",
    'why.say.rose': "{name} tăng {amount}{paren} {against}",
    'why.say.fell': "{name} giảm {amount}{paren} {against}",
    'why.say.same': "{name} không đổi {against}",
    'why.say.step': "{name}: {amount} tiền trong kỳ",
    'why.say.withDrivers': "{head}: {drivers}.",
    'why.say.alone': "{head}.",
    'why.say.rest': "phần còn lại {amount}",
    'why.say.notExplained': "{name} thay đổi {amount}{percent}, {under}, nên không cần giải thích.",
    'why.say.sameNotExplained': "{name} không đổi {against}, nên không cần giải thích.",
    'why.say.noComparison': "{name}: sổ sách không có năm nào trước đó để so sánh.",
    'why.under.percent': "dưới ngưỡng {percent}%",
    'why.under.amount': "dưới ngưỡng số tiền {amount}",
    'why.under.both': "dưới cả ngưỡng {percent}% và ngưỡng số tiền {amount}",
    'why.rule.sentence': "Chúng tôi giải thích một thay đổi khi nó từ {percent}% trở lên và từ {amount} {currency} trở lên ({why}).",
    'why.rule.income': "{share}% thu nhập kỳ này",
    'why.rule.expense': "{share}% chi phí kỳ này",
    'why.rule.floor': "mức sàn cho {currency}",
    'why.rule.title': "Thay đổi nào được giải thích",
    'why.noKey.party': "không có đối tác",
    'why.noKey.costCenter': "chưa gán trung tâm chi phí",
    'why.noKey.project': "chưa gán dự án",
    'why.statementMoves': "báo cáo chuyển dòng",
    'why.remainder.notFromItemLines': "không từ dòng hàng hóa",
    'why.remainder.notFromStockMoves': "không từ biến động kho",
    'why.pv.more': "{amount} do bán nhiều hơn",
    'why.pv.fewer': "{amount} do bán ít hơn",
    'why.pv.higher': "{amount} do giá cao hơn",
    'why.pv.lower': "{amount} do giá thấp hơn",
    'why.pv.priceOnly': "{amount} do giá, kỳ gốc không có số lượng",
    'why.pv.note': "Sản lượng tính theo giá kỳ trước, giá tính trên sản lượng kỳ này; không tách riêng ảnh hưởng cơ cấu.",
    'why.pv.totalNew': "trong đó sản phẩm mới {amount}",
    'why.pv.totalGone': "trong đó sản phẩm không còn bán {amount}",
    'why.splitBy': "Tách theo",
    'why.dimension.account': "Tài khoản",
    'why.dimension.party': "Khách hàng hoặc nhà cung cấp",
    'why.dimension.costCenter': "Trung tâm chi phí",
    'why.dimension.project': "Dự án",
    'why.dimension.document': "Chứng từ",
    'why.dimension.item': "Sản phẩm",
    'why.col.now': "Kỳ này",
    'why.col.before': "Kỳ trước",
    'why.col.actual': "Thực tế",
    'why.col.budget': "Ngân sách",
    'why.col.change': "Thay đổi",
    'why.col.percent': "%",
    'why.col.volume': "Sản lượng",
    'why.col.price': "Giá",
    'why.rest': "Phần còn lại ({count})",
    'why.restLess': "Thu gọn",
    'why.restShow': "Xem phần còn lại",
    'why.more': "Còn {count} dòng nữa. Tải CSV để xem tất cả.",
    'why.total': "Tổng",
    'why.upsDowns': "Tăng {ups} · giảm {downs}",
    'why.drivers': "Yếu tố tác động",
    'why.showAnyway': "Vẫn xem các yếu tố",
    'why.empty': "Không có biến động nào trong cả hai kỳ.",
    'why.emptyStatus': "Không có yếu tố nào: không có biến động.",
    'why.narrow': "Thu hẹp theo {label}",
    'why.openDocument': "Mở {label}",
    'why.base.previousPeriod': "So với kỳ trước, {from} – {to}",
    'why.base.previousYear': "So với cùng kỳ năm trước, {from} – {to}",
    'why.base.budget': "So với ngân sách {budget}",
    'why.base.none': "Không có kỳ trước để so sánh",
    'why.range': "{from} – {to}",
    'why.trail': "Vị trí hiện tại",
    'why.trail.documents': "chứng từ",
    'why.changeLink': "Vì sao {subject} thay đổi: {amount}",
    'why.compareHint': "Bật So sánh với để xem điều gì thay đổi và vì sao.",
    'why.changeHidden': "Không có cột Thay đổi khi lọc theo trung tâm chi phí hoặc dự án, hay khi giữ các bút toán kết chuyển: phần vì sao số liệu thay đổi đọc toàn bộ tài khoản.",
    'why.stepLink': "vì sao?",
    'why.stepLinkLabel': "Vì sao tiền biến động ở {step}: {amount}",
    'why.budgetLinkLabel': "Vì sao {account} khác ngân sách: {amount}",
    'bridge.tabs': "Trang hiển thị",
    'bridge.tab.statement': "Báo cáo",
    'bridge.tab.bridge': "Từ lợi nhuận đến tiền",
    'bridge.col.step': "Bước",
    'bridge.col.amount': "Ảnh hưởng đến tiền",
    'bridge.accounts': "Các tài khoản",
    'bridge.say.notTied': "Báo cáo lưu chuyển tiền tệ không khớp (chênh lệch {difference}), nên các bước này chưa giải thích hết biến động tiền.",
    'bridge.say.profit': "Lợi nhuận {amount}",
    'bridge.say.loss': "Lỗ {amount}",
    'bridge.say.netAssetsSame': "Tài sản thuần không đổi",
    'bridge.say.netAssetsFell': "Tài sản thuần giảm {amount}",
    'bridge.say.netAssetsGrew': "Tài sản thuần tăng {amount}",
    'bridge.say.cashSame': "và tiền không đổi",
    'bridge.say.cashFellBut': "nhưng tiền giảm {amount}",
    'bridge.say.cashFellAnd': "và tiền giảm {amount}",
    'bridge.say.cashRoseBut': "nhưng tiền tăng {amount}",
    'bridge.say.cashRoseAnd': "và tiền tăng {amount}",
    'bridge.say.head': "{profit}, {cash}",
    'bridge.say.steps': ": {steps}",
    'bridge.say.end': ".",
    'bridge.say.rest': "các bước khác cộng lại {amount}",
    'bridge.say.label': "{label}: {amount}",
    'bridge.stepsBroken': "Các bước không cộng đúng bằng biến động tiền: chênh lệch {difference}.",
    'bridge.startDiffers': "Sổ sách bắt đầu trong kỳ này, nên lợi nhuận ở đây là của báo cáo lưu chuyển tiền tệ, {start}, không tính số liệu bút toán mở sổ mang vào; báo cáo kết quả kinh doanh ghi {pl}.",
    'bridge.vn.note': "B03 bắt đầu từ lợi nhuận trước thuế (mã số 01), không phải lợi nhuận sau thuế, và trình bày thuế TNDN đã nộp ở dòng riêng (mã 16 trên B03-DNN). Các dòng vốn lưu động nhóm tài khoản theo số hiệu: phải trả người bán và thuế, tách riêng ở báo cáo lưu chuyển tiền tệ, có thể chung một mã số. Mỗi mã số là báo cáo lưu chuyển tiền tệ sắp xếp lại (21 đến 36 là tiền thực chi, thực thu); 50, 60, 61 và 70 là cùng các tổng.",
    'bridge.vn.link': "Xem {form} cho cùng kỳ",
    'cf.title': 'Báo cáo lưu chuyển tiền tệ',
    'cf.method':
      'Phương pháp gián tiếp: từ lợi nhuận, điều chỉnh các khoản không bằng tiền, các khoản lãi, lỗ có dòng tiền thuộc hoạt động đầu tư hoặc tài chính, và vốn lưu động.',
    'cf.line': 'Chỉ tiêu',
    'cf.operating': 'Hoạt động kinh doanh',
    'cf.netProfit': 'Lợi nhuận trong kỳ',
    'cf.operatingTotal': 'Lưu chuyển tiền thuần từ hoạt động kinh doanh',
    'cf.investing': 'Hoạt động đầu tư',
    'cf.investingTotal': 'Lưu chuyển tiền thuần từ hoạt động đầu tư',
    'cf.financing': 'Hoạt động tài chính',
    'cf.financingTotal': 'Lưu chuyển tiền thuần từ hoạt động tài chính',
    'cf.unclassified': 'Chưa phân loại',
    'cf.unclassifiedTotal': 'Tổng chưa phân loại',
    'cf.netCashFromActivities': 'Lưu chuyển tiền thuần từ các hoạt động',
    'cf.exchangeEffect': 'Ảnh hưởng của thay đổi tỷ giá đến tiền',
    'cf.netChange': 'Lưu chuyển tiền thuần trong kỳ',
    'cf.openingCash': 'Tiền đầu kỳ',
    'cf.openingBalances': 'Số dư đầu kỳ mang sang',
    'cf.closingCash': 'Tiền cuối kỳ',
    'cf.line.depreciation': 'Khấu hao TSCĐ',
    'cf.line.provisions': 'Các khoản dự phòng',
    'cf.line.unrealisedExchange': 'Chênh lệch tỷ giá chưa thực hiện',
    'cf.line.unrealisedExchangeOnCash':
      'Chênh lệch tỷ giá chưa thực hiện của tiền',
    'cf.line.realisedExchange':
      'Chênh lệch tỷ giá đã thực hiện của các khoản vay, cho vay và đầu tư',
    'cf.line.realisedExchangeOnCash': 'Chênh lệch tỷ giá đã thực hiện của tiền',
    'cf.line.disposalGainLoss': 'Lãi, lỗ thanh lý, nhượng bán TSCĐ',
    'cf.line.restrictedLongLivedContributions':
      'Khoản tài trợ hạn chế cho tài sản dài hạn',
    'cf.line.restrictedLongLivedReceipts':
      'Tiền thu từ khoản tài trợ hạn chế cho tài sản dài hạn',
    'cf.line.receivables': 'Phải thu khách hàng',
    'cf.line.otherReceivables': 'Phải thu khác, tạm ứng và ký quỹ',
    'cf.line.inventories': 'Hàng tồn kho',
    'cf.line.prepaid': 'Chi phí trả trước',
    'cf.line.payables': 'Phải trả người bán',
    'cf.line.taxes': 'Thuế và các khoản phải nộp',
    'cf.line.employees': 'Phải trả người lao động',
    'cf.line.accruals': 'Chi phí phải trả',
    'cf.line.otherPayables': 'Phải trả khác',
    'cf.line.temporary': 'Tài khoản tạm (số dư đầu kỳ)',
    'cf.line.fixedAssets': 'Tài sản cố định',
    'cf.line.fixedAssetDisposals':
      'Tiền thu từ thanh lý, nhượng bán TSCĐ, BĐSĐT và các tài sản dài hạn khác',
    'cf.line.investments': 'Đầu tư',
    'cf.line.loansGiven': 'Cho vay',
    'cf.line.borrowings': 'Vay',
    'cf.line.ownerContributions': 'Vốn góp của chủ sở hữu',
    'cf.line.distributions': 'Rút vốn và chia lợi nhuận',
    'cf.line.otherEquity': 'Biến động vốn khác',
    'cf.basis.title': 'Cách phân loại các chỉ tiêu',
    'cf.basis.chart': 'Hệ thống tài khoản: {chart}. Tài khoản tiền: {cash}.',
    'cf.basis.accounts': 'Tài khoản bảng cân đối và chỉ tiêu: {count}',
    'cf.basis.section': 'Phần và chỉ tiêu',
    'cf.basis.source': 'Phân loại theo',
    'cf.basis.unclassified': 'Tài khoản chưa phân loại: {count}',
    'cf.basis.entries':
      'Bút toán kết chuyển loại trừ: {closing}. Bút toán đánh giá lại loại trừ: {revaluation}. Thiết lập riêng của công ty: {settings}.',
    'cf.section.cash': 'Tiền',
    'cf.section.operating': 'Kinh doanh',
    'cf.section.investing': 'Đầu tư',
    'cf.section.financing': 'Tài chính',
    'cf.section.unclassified': 'Chưa phân loại',
    'cf.source.company': 'Thiết lập của công ty',
    'cf.source.chart': 'Hệ thống tài khoản',
    'cf.source.accountType': 'Loại tài khoản',
    'cf.source.equity': 'Tài khoản vốn chủ sở hữu',
    'cf.source.equityRoot': 'Thuộc nhóm vốn chủ sở hữu',
    'cf.source.null': 'Chưa phân loại',
    'ce.title': 'Báo cáo biến động vốn chủ sở hữu',
    'ce.movement': 'Biến động',
    'ce.col.capital': 'Vốn góp',
    'ce.col.sharePremium': 'Thặng dư vốn',
    'ce.col.otherEquity': 'Vốn khác',
    'ce.col.retainedEarnings': 'Lợi nhuận chưa phân phối',
    'ce.col.unclosedProfit': 'Lợi nhuận chưa kết chuyển',
    'ce.row.opening': 'Số dư đầu kỳ',
    'ce.openingBroughtIn':
      'Số dư đầu kỳ gồm số dư mang sang ngày {date} ({entries}), ngày sổ sách bắt đầu.',
    'ce.row.profit': 'Lợi nhuận trong kỳ',
    'ce.row.contributions': 'Vốn góp thêm',
    'ce.row.distributions': 'Rút vốn và chia lợi nhuận',
    'ce.row.others': 'Biến động khác',
    'ce.row.profitClosed': 'Lợi nhuận kết chuyển vào vốn',
    'ce.row.closing': 'Số dư cuối kỳ',
    'ce.basis.title': 'Cách phân loại tài khoản vốn chủ sở hữu',
    'ce.basis.chart':
      'Hệ thống tài khoản: {chart}. Bút toán kết chuyển trong kỳ: {count}.',
    'ce.basis.accounts': 'Tài khoản vốn chủ sở hữu: {count}',
    'ce.basis.component': 'Thành phần',
    'ce.basis.movement': 'Biến động được tính là',
    'ce.movementKind.contributions': 'Vốn góp',
    'ce.movementKind.distributions': 'Phân phối',
    'ce.movementKind.others': 'Khác',
    'forms.title': 'Mẫu báo cáo theo quy định',
    'forms.none.title': 'Không có mẫu báo cáo theo quy định cho công ty này',
    'forms.none.what':
      'Pacioli có mẫu báo cáo theo quy định cho công ty ở Việt Nam và Ấn Độ, và các dòng Form 990 cho tổ chức phi lợi nhuận ở Mỹ. Cân đối phát sinh, Kết quả kinh doanh và Bảng cân đối của bạn nằm trong mục Báo cáo.',
    'forms.choose': 'Mẫu báo cáo',
    // issue 111 C2 (task vn11): the forms page's statements in VND.
    'forms.vnd.currency': 'Đơn vị tiền',
    'forms.vnd.year': 'Năm tài chính',
    'forms.vnd.noYear': 'Chưa có năm tài chính nào kết thúc. Báo cáo bằng VND lập cho cả một năm đã kết thúc; năm đầu tiên kết thúc ngày {date}.',
    'forms.vnd.askTitle': 'Tỷ giá cho báo cáo bằng VND, {start} – {end}',
    'forms.vnd.changeTitle': 'Sửa tỷ giá cho {start} – {end}',
    'forms.vnd.askIntro': 'Sổ sách ghi bằng {from}. Nhập tỷ giá của năm một lần: B01-DN, B02-DN và B03-DN của năm này đều dùng chung. Có thể lưu một phần bây giờ, phần còn lại sau.',
    'forms.vnd.askOwner': 'Sổ sách ghi bằng {from}. Chủ doanh nghiệp nhập các tỷ giá này một lần cho cả năm; trước đó chưa xem được báo cáo bằng VND. Còn thiếu:',
    'forms.vnd.f.closingRate': 'Tỷ giá cuối năm, ngày {end} (VND/{from})',
    'forms.vnd.f.averageRate': 'Tỷ giá bình quân của năm (VND/{from})',
    'forms.vnd.f.openingRate': 'Tỷ giá đầu năm, ngày {start}, ngày cuối của năm trước (VND/{from})',
    'forms.vnd.f.comparativeAverageRate': 'Tỷ giá bình quân của năm trước (VND/{from})',
    'forms.vnd.f.comparativeOpeningRate': 'Tỷ giá đầu năm của năm trước (VND/{from})',
    'forms.vnd.f.spotRates': 'Tỷ giá ngày {date}, ngày vốn chủ sở hữu thay đổi (VND/{from})',
    'forms.vnd.f.equityAtStart': 'Tài khoản {account} bằng VND tại ngày {date}',
    'forms.vnd.fromStatement': '(tính từ báo cáo năm {start} – {end})',
    'forms.vnd.workedOutAbove': 'Báo cáo năm trước cho kết quả {worked}, nhiều hơn số đã lưu {gap}.',
    'forms.vnd.workedOutBelow': 'Báo cáo năm trước cho kết quả {worked}, ít hơn số đã lưu {gap}.',
    'forms.vnd.workedOutField': 'Tính từ báo cáo năm {start} – {end}: {dong}. Chỉ nhập số nếu muốn dùng số khác.',
    'forms.vnd.chainStops': 'Chưa tính được từ báo cáo năm trước: tỷ giá năm {start} – {end} chưa đủ.',
    'forms.vnd.openYear': 'Mở năm {start} – {end}',
    'forms.vnd.line.workedOutAbove': '{account} đầu năm: dùng {used}; báo cáo năm trước cho kết quả {worked}, nhiều hơn {gap}.',
    'forms.vnd.line.workedOutBelow': '{account} đầu năm: dùng {used}; báo cáo năm trước cho kết quả {worked}, ít hơn {gap}.',
    'forms.vnd.line.fromStatement': 'Vốn chủ sở hữu đầu năm được tính từ báo cáo năm {start} – {end}.',
    'forms.vnd.fromYearBefore': '(đã lưu cho năm trước)',
    'forms.vnd.savedOn': '(lưu ngày {date})',
    'forms.vnd.equityBooks': 'Sổ sách ghi {usd} {from} tại ngày {date}.',
    'forms.vnd.equityStale': 'Trước đây đã lưu {dong} VND, khi sổ sách ghi một số khác: hãy nhập lại.',
    'forms.vnd.moved': 'Vốn chủ sở hữu thay đổi {usd} vào ngày {date}.',
    'forms.vnd.read.rate': 'Đọc là {rate}: {usd} {from} = {dong} VND.',
    'forms.vnd.read.implied': 'Đọc là {dong} VND: tương ứng {rate} VND/{from} so với {usd} {from} trên sổ.',
    'forms.vnd.read.dong': 'Đọc là {dong} VND.',
    'forms.vnd.r.twoWays': 'Số này có thể đọc là {grouped} hoặc {decimal}. Số tiền VND là đồng chẵn: hãy ghi {plain}.',
    'forms.vnd.r.empty': 'Nhập số tiền bằng VND.',
    'forms.vnd.r.format': 'Không đọc được số tiền này. Hãy ghi như {example}.',
    'forms.vnd.r.decimals': 'Số tiền VND là đồng chẵn, không có phần thập phân.',
    'forms.vnd.r.long': 'Tối đa 15 chữ số.',
    'forms.vnd.doubt': '{rate} khác xa các tỷ giá khác của năm. Có thiếu hoặc thừa một chữ số không?',
    'forms.vnd.earlier': 'Tỷ giá trước đây',
    'forms.vnd.earlierLine': '{what}: {value}, lưu ngày {date}',
    'forms.vnd.clearedValue': 'đã xóa',
    'forms.vnd.changeNote': 'Những gì đã in với tỷ giá lưu ngày {date} vẫn giữ số liệu cũ. Khi lưu, báo cáo bằng VND sẽ thay đổi từ nay.',
    'forms.vnd.save': 'Lưu tỷ giá',
    'forms.vnd.cancel': 'Hủy',
    'forms.vnd.stillMissing.other': 'Sau lần lưu này còn thiếu {count}.',
    'forms.vnd.nothingMissing': 'Sau lần lưu này không còn thiếu gì.',
    'forms.vnd.nothingTyped': 'Chưa nhập tỷ giá nào.',
    'forms.vnd.nothingChanged': 'Không có gì thay đổi: đây là các tỷ giá đã lưu.',
    'forms.vnd.saved': 'Đã lưu tỷ giá, ghi nhận là {id}.',
    'forms.vnd.change': 'Sửa tỷ giá',
    'forms.vnd.header': 'Trình bày bằng VND, chuyển đổi từ sổ sách ghi bằng {from}.',
    'forms.vnd.line.closingRate': 'Tài sản và nợ phải trả: {rate}, tỷ giá ngày {date}.',
    'forms.vnd.line.averageRate': 'Doanh thu và chi phí: {rate}, tỷ giá bình quân của năm.',
    'forms.vnd.line.openingRate': 'Đầu năm: {rate}, tỷ giá ngày {date}.',
    'forms.vnd.line.comparativeAverageRate': 'Năm trước: {rate}, tỷ giá bình quân của năm đó.',
    'forms.vnd.line.spotRates': 'Vốn theo tỷ giá ngày phát sinh: {list}.',
    'forms.vnd.line.equityAtStart': 'Vốn chủ sở hữu tại ngày {date}: {list}.',
    'forms.vnd.line.saved': 'Tỷ giá do chủ doanh nghiệp lưu ngày {date}.',
    'forms.vnd.line.savedReplacing': 'Tỷ giá do chủ doanh nghiệp lưu ngày {date}, thay cho tỷ giá lưu ngày {earlier}.',
    'forms.vnd.line.yearBefore': 'Tỷ giá đầu năm và tỷ giá so sánh là tỷ giá đã lưu cho năm trước.',
    'forms.notApplies': 'không áp dụng cho công ty này',
    // core2 r135 (issue 110): the interim statements.
    'forms.interim.periods': "Các kỳ của năm tài chính này:",
    'forms.interim.period.Q1': "Quý I",
    'forms.interim.period.Q2': "Quý II",
    'forms.interim.period.Q3': "Quý III",
    'forms.interim.period.Q4': "Quý IV",
    'forms.interim.period.Q5': "Quý V",
    'forms.interim.period.H1': "6 tháng đầu năm",
    'forms.interim.choosePeriod': "{form} là báo cáo giữa niên độ, lập cho một quý của năm tài chính (kể cả quý IV) hoặc 6 tháng đầu năm. Hãy chọn một kỳ ở trên.",
    'forms.interim.reads': "Báo cáo giữa niên độ cho {period}: {from} – {to}.",
    // v121 (issue 121): an opening inside the quarter that brings in the year's income and expense as one sum.
    'forms.interim.indeterminate': "Sổ sách bắt đầu ngày {date} bằng một bút toán số dư đầu kỳ đưa vào doanh thu và chi phí của năm đến ngày đó thành một số tổng, nên Pacioli không biết phần nào thuộc {period}. Số liệu kỳ này của các tài khoản đó, và các chỉ tiêu tính từ chúng, được để trống (—) thay vì hiển thị sai; số lũy kế từ đầu năm vẫn đầy đủ. Để có số liệu này, hãy tách doanh thu và chi phí khỏi bút toán số dư đầu kỳ {entries} ngày {date}: đưa phần đến hết quý trước vào bút toán số dư đầu kỳ ngày {from}, và phần còn lại vào các bút toán ghi ngày trong {period}.",
    // core2 r136 (Product/UX r135 S4): the period mid-sentence.
    'forms.interim.periodIn.Q1': 'quý I',
    'forms.interim.periodIn.Q2': 'quý II',
    'forms.interim.periodIn.Q3': 'quý III',
    'forms.interim.periodIn.Q4': 'quý IV',
    'forms.interim.periodIn.Q5': "quý V",
    'forms.interim.periodIn.H1': '6 tháng đầu năm',
    // core2 r136b: the set, beside the form's Vietnamese name.
    'forms.interim.set.full': 'dạng đầy đủ',
    'forms.interim.set.condensed': 'dạng tóm lược',
    'forms.interim.reading.halfYearColumns': "Câu hỏi cho kế toán của bạn: mẫu in cột của quý và cột lũy kế từ đầu năm; với 6 tháng đầu năm, Pacioli hiển thị cả hai cặp cột, cùng số liệu của 6 tháng. Nếu báo cáo chỉ cần một cặp cột, Pacioli sẽ bỏ cặp thứ hai.",
    'forms.interim.reading.total100': "Câu hỏi cho kế toán của bạn: mẫu B01a-DN in công thức của mã số 100 không có mã số 160 (tài sản ngắn hạn khác), trong khi mẫu năm B01-DN và mẫu tóm lược B01b-DN có. Pacioli cộng cả 160, như mẫu năm.",
    // core2 r137 (Product/UX r136b S3): r136's readings, in the page's words.
    'forms.interim.reading.financialAndOther': "Câu hỏi cho kế toán của bạn: mã số 31 của B02b-DN là \"Doanh thu hoạt động tài chính và thu nhập khác\". Pacioli lấy tổng mã số 22 (doanh thu hoạt động tài chính) và 31 (thu nhập khác) của B02-DN.",
    'forms.interim.reading.reclassified62': "Câu hỏi cho kế toán của bạn: mã số 62 của B03b-DN (ảnh hưởng của việc tái phân loại các khoản tương đương tiền cuối kỳ) không có trên mẫu năm B03-DN. Pacioli để trống: Pacioli không phân biệt các khoản tương đương tiền với các khoản tiền gửi khác.",
    'forms.interim.reading.numberingB09a': "Câu hỏi cho kế toán của bạn: mẫu B09a-DN in từ mục IV sang mục VI, không có mục V. Pacioli giữ cách đánh số như mẫu in.",
    // core2 r137: a fiscal year, or the one before, not 12 months (Q-110-11).
    'forms.interim.reading.longYear': "Câu hỏi cho kế toán của bạn: năm tài chính này, hoặc năm trước đó, không phải 12 tháng (năm tài chính đầu tiên có thể đến 15 tháng). Thông tư 99 tính quý từ ngày đầu năm, nhưng không nói quý thứ năm là gì, cũng không nói cột năm trước so với kỳ nào. Pacioli tính quý đến hết năm, và để trống số liệu năm trước nếu những ngày đó thuộc năm nay.",
    'forms.otherType.tt99': '{form} là báo cáo theo Thông tư 99/2025, dành cho công ty thuộc loại hình đó. Loại hình của công ty này: {type}. Các mẫu của công ty có trong danh sách.',
    'forms.otherType.tt58': '{form} là báo cáo theo Thông tư 58/2026, dành cho doanh nghiệp siêu nhỏ. Loại hình của công ty này: {type}. Các mẫu của công ty có trong danh sách.',
    'forms.filing.unknown': 'Năm này chưa đặt nhóm thuế, nên chưa biết có phải nộp không: nhóm 2 và nhóm 4 phải nộp, nhóm 1 và nhóm 3 thì không.',
    'forms.filing.none': 'Nhóm {group} không phải nộp (Thông tư 58/2026 Điều 10 khoản 1 điểm b): báo cáo được lưu cùng sổ kế toán.',
    'forms.filing.due': 'Nộp cho cơ quan nhà nước có thẩm quyền trong 90 ngày kể từ ngày kết thúc năm tài chính (nhóm 2 và nhóm 4, Thông tư 58/2026 Điều 10 khoản 1 điểm a): hạn {date}.',
    'forms.fill.see': 'Xem thuyết minh {note} ({what}).',
    'forms.earlierTypeLink': 'Đọc {from} – {to}',
    'forms.earlierTypeLine': 'Đến ngày {to}, loại hình của công ty này là {type}: báo cáo của những ngày đó được đọc với kỳ kết thúc chậm nhất vào ngày {to}.',
    'forms.noteName.VN-B09-DNN-VI': 'Thuyết minh BCTC (B09-DNN) VI: Thông tin bổ sung cho Báo cáo kết quả hoạt động kinh doanh',
    'forms.noteName.VN-B09-DNN-V13': 'Thuyết minh BCTC (B09-DNN) V.13: Bảng đối chiếu biến động của vốn chủ sở hữu',
    'forms.noteName.VN-B09-DNN-V11': 'Thuyết minh BCTC (B09-DNN) V.11: Vay và nợ thuê tài chính',
    'forms.noteName.VN-B09-DNN-V10': 'Thuyết minh BCTC (B09-DNN) V.10: Thuế và các khoản phải nộp nhà nước',
    'forms.noteName.VN-B09-DNN-V01': 'Thuyết minh BCTC (B09-DNN) V.1: Tiền và tương đương tiền',
    'forms.noteName.VN-B09-DNN-V02': 'Thuyết minh BCTC (B09-DNN) V.2: Các khoản đầu tư tài chính',
    'forms.noteName.VN-B09-DNN-V04': 'Thuyết minh BCTC (B09-DNN) V.4: Hàng tồn kho',
    'forms.noteName.VN-B09-DNN-V06': 'Thuyết minh BCTC (B09-DNN) V.6: Tăng, giảm bất động sản đầu tư',
    'forms.noteName.VN-B09-DNN-V07': 'Thuyết minh BCTC (B09-DNN) V.7: Xây dựng cơ bản dở dang',
    'forms.noteName.VN-B09-DNN-V08': 'Thuyết minh BCTC (B09-DNN) V.8: Tài sản khác',
    'forms.noteName.VN-B09-DNN-V12': 'Thuyết minh BCTC (B09-DNN) V.12: Dự phòng phải trả',
    'forms.noteName.VN-B09-DNN-V09': 'Thuyết minh BCTC (B09-DNN) V.9: Các khoản phải trả',
    'forms.noteName.VN-B09-DNN-V05': 'Thuyết minh BCTC (B09-DNN) V.5: Tăng, giảm tài sản cố định',
    'forms.noteName.VN-B09-DNN-V03': 'Thuyết minh BCTC (B09-DNN) V.3: Các khoản phải thu',
    'forms.noteName.VN-B09-DN-V01': 'Thuyết minh BCTC (B09-DN) V.1: Tiền và các khoản tương đương tiền',
    'forms.noteName.VN-B09-DN-V02': 'Thuyết minh BCTC (B09-DN) V.2: Các khoản đầu tư tài chính',
    'forms.noteName.VN-B09-DN-V03': 'Thuyết minh BCTC (B09-DN) V.3: Phải thu của khách hàng',
    'forms.noteName.VN-B09-DN-V04': 'Thuyết minh BCTC (B09-DN) V.4, V.5: Phải thu khác và tài sản thiếu chờ xử lý',
    'forms.noteName.VN-B09-DN-V07': 'Thuyết minh BCTC (B09-DN) V.7, V.8: Hàng tồn kho và tài sản dở dang dài hạn',
    'forms.noteName.VN-B09-DN-V09': 'Thuyết minh BCTC (B09-DN) V.9–V.11, V.13: Tăng, giảm tài sản cố định và bất động sản đầu tư',
    'forms.noteName.VN-B09-DN-V12': 'Thuyết minh BCTC (B09-DN) V.12.1: Tài sản sinh học, trừ súc vật đã trưởng thành',
    'forms.noteName.VN-B09-DN-V12B': 'Thuyết minh BCTC (B09-DN) V.12.2: Súc vật cho sản phẩm định kỳ đã trưởng thành',
    'forms.noteName.VN-B09-DN-V14': 'Thuyết minh BCTC (B09-DN) V.14, V.15: Chi phí chờ phân bổ và tài sản khác',
    'forms.noteName.VN-B09-DN-V16': 'Thuyết minh BCTC (B09-DN) V.16: Vay và nợ thuê tài chính',
    'forms.noteName.VN-B09-DN-V17': 'Thuyết minh BCTC (B09-DN) V.17: Phải trả người bán',
    'forms.noteName.VN-B09-DN-V18': 'Thuyết minh BCTC (B09-DN) V.18, V.20–V.22: Cổ tức, chi phí phải trả, phải trả khác và doanh thu chờ phân bổ',
    'forms.noteName.VN-B09-DN-V19': 'Thuyết minh BCTC (B09-DN) V.19: Thuế và các khoản phải nộp nhà nước',
    'forms.noteName.VN-B09-DN-V23': 'Thuyết minh BCTC (B09-DN) V.23, V.26: Trái phiếu phát hành và thuế thu nhập hoãn lại',
    'forms.noteName.VN-B09-DN-V25': 'Thuyết minh BCTC (B09-DN) V.25: Dự phòng phải trả',
    'forms.noteName.VN-B09-DN-V27': 'Thuyết minh BCTC (B09-DN) V.27 a): Bảng đối chiếu biến động của vốn chủ sở hữu',
    'forms.noteName.VN-B09-DN-V29': 'Thuyết minh BCTC (B09-DN) V.29: Chênh lệch tỷ giá',
    'forms.noteName.VN-B09-DN-VII': 'Thuyết minh BCTC (B09-DN) VII: Thông tin bổ sung cho Báo cáo kết quả hoạt động kinh doanh',
    'forms.fill.prepares': 'Kế toán lập bảng này; Pacioli chưa lập.',
    'forms.fill.writes': 'Kế toán viết phần thuyết minh này.',
    'forms.fill.term': 'Kế toán điền; Pacioli không theo dõi kỳ hạn, nên số này đang nằm ở phần ngắn hạn.',
    'forms.fill.overdue': 'Kế toán điền; Pacioli không xác định nợ quá hạn hay nợ khó đòi ở đây.',
    'forms.fill.deposits': 'Kế toán điền; Pacioli không tách tiền gửi có kỳ hạn gốc không quá 3 tháng.',
    'forms.fill.noAccount': 'Kế toán điền chi tiết; hệ thống tài khoản không có tài khoản riêng, số này nằm trong dòng tổng.',
    'forms.fill.interest': 'Kế toán điền theo hồ sơ vay; lãi vay đang nằm chung trong TK 635.',
    'forms.fill.detail': 'Kế toán điền chi tiết; Pacioli cho số tổng.',
    'forms.fill.property': 'Kế toán điền; doanh thu và giá vốn bán bất động sản đầu tư nằm trong TK 511 và 632.',
    'forms.fill.taxOwed': 'Kế toán điền; thuế Nhà nước còn phải trả lại đang là số âm ở phần a).',
    'forms.fill.pledged': 'Kế toán điền; Pacioli không ghi nhận tài sản thế chấp, cầm cố.',
    'forms.fill.stock': 'Kế toán điền; Pacioli không đánh giá phẩm chất hàng tồn kho.',
    'forms.fill.impairment': 'Kế toán điền; Pacioli không tính tổn thất do suy giảm giá trị.',
    'forms.fill.register': 'Kế toán điền theo sổ tài sản cố định.',
    'forms.fill.fairValue': 'Kế toán điền; Pacioli không theo dõi giá trị hợp lý hay giá trị có thể thu hồi.',
    'forms.fill.investmentProvision': 'Kế toán điền; TK 2292 dùng chung cho mọi khoản đầu tư, số này đang nằm ở phần c).',
    'forms.fill.debtProvision': 'Kế toán điền; TK 2293 dùng chung cho mọi khoản phải thu.',
    'forms.fill.taxSetOff': 'Kế toán điền; Pacioli không bù trừ thuế thu nhập hoãn lại.',
    'forms.fill.restrictedCash': 'Kế toán điền; Pacioli không tách tiền bị hạn chế sử dụng, nên số này đang nằm ở V.1.',
    'forms.fill.movedKind': 'Được tính cả vào cột giảm và cột tăng; kế toán xem lại.',
    'forms.fill.translation': 'Kế toán điền; Pacioli không chuyển đổi báo cáo tài chính lập bằng ngoại tệ.',
    'forms.fill.related': 'Kế toán điền; Pacioli chỉ biết các bên liên kết đã đánh dấu cho thuế, và chưa dùng ở đây.',
    'forms.tt132NotPrinted': 'Kỳ này thuộc năm tài chính vẫn áp dụng Thông tư 132/2018 (bắt đầu trước ngày 01/7/2026), nên Pacioli chỉ hiển thị báo cáo theo Thông tư 58 trên màn hình, không in và không lưu thành tệp: báo cáo in theo Thông tư 58 sẽ như được lập theo sai thông tư. Năm này nộp báo cáo nào là câu hỏi dành cho kế toán của bạn.',
    'forms.refused': 'Máy chủ đã từ chối yêu cầu này ({code}); không có gì được lưu hay thay đổi.',
    'forms.otherType.tt133': '{form} là mẫu theo Thông tư 133/2016, dành cho công ty thuộc loại hình đó. Loại hình của công ty này: {type}. Các mẫu của công ty có trong danh sách.',
    'forms.otherType.noType': 'chưa đặt',
    'forms.otherType.household': '{form} là mẫu theo Thông tư 133/2016, dành cho doanh nghiệp. Hộ kinh doanh không phải doanh nghiệp: hộ ghi sổ theo Thông tư 152/2025 (S1a-HKD hoặc S2a-HKD), trên trang của hộ.',
    'forms.hiddenChart.household': 'Hộ kinh doanh không phải doanh nghiệp, nên không có mẫu báo cáo nào ở đây dành cho hộ. Sổ của hộ (Thông tư 152/2025) ở trang Sổ thu chi và thuế hộ kinh doanh.',
    'forms.householdLink': 'Mở sổ thu chi hộ kinh doanh',
    'forms.otherType.micro': '{form} là mẫu theo Thông tư 133/2016. Doanh nghiệp siêu nhỏ ghi sổ và lập báo cáo theo Thông tư 58/2026 (năm tài chính bắt đầu trước ngày 01/7/2026: Thông tư 132/2018), theo nhóm thuế của mình.',
    'forms.hiddenChart.micro': 'Doanh nghiệp siêu nhỏ ghi sổ và lập báo cáo theo Thông tư 58/2026, theo nhóm thuế của mình, nên các mẫu theo Thông tư 133 không dành cho doanh nghiệp. Báo cáo của doanh nghiệp, B01-DNSN và B02-DNSN, có trong danh sách dưới đây (nhóm 2 và nhóm 4 phải nộp).',
    'cit.hiddenChart.another': 'Thuế thu nhập doanh nghiệp ở đây không đọc cho loại hình của công ty này: nó được đọc từ B02-DNN, một mẫu theo Thông tư 133, không phải của công ty này.',
    'cit.hiddenChart.household': 'Hộ kinh doanh không kê khai thuế thu nhập doanh nghiệp (03/TNDN, hay tạm nộp theo quý): hộ không phải doanh nghiệp. Sổ và thuế của hộ ở trang Sổ thu chi và thuế hộ kinh doanh.',
    'cit.hiddenChart.micro': 'Doanh nghiệp này nay là doanh nghiệp siêu nhỏ, nên năm này không được đọc từ B02-DNN. Thuế thu nhập của doanh nghiệp siêu nhỏ được đọc từ báo cáo theo Thông tư 58/2026 (B02-DNSN); năm tài chính bắt đầu trước ngày 01/7/2026, với sổ theo Thông tư 132/2018, không được đọc.',
    'forms.booksLinkPlain': 'Mở Sổ kế toán',
    'forms.chooseOne': 'Chọn một mẫu',
    'forms.asOf': 'Tại ngày',
    'forms.preview':
      'Bản xem trước, cần kế toán rà soát: đối chiếu từng số với nguồn của nó trước khi nộp.',
    'forms.layoutNotes': 'Ghi chú về mẫu biểu (bằng tiếng Anh)',
    'forms.foundation990Lines': 'Đây là các dòng của Mẫu 990, giữ lại để tham khảo. Quỹ tư nhân nộp Mẫu 990-PF thay cho mẫu này; Pacioli chưa lập bản tóm tắt của mẫu đó.',
    'forms.col.line': 'Chỉ tiêu',
    'forms.col.code': 'Mã số',
    'forms.col.note': 'Thuyết minh',
    'forms.col.trace': 'Nguồn số liệu',
    'forms.checkLines': 'Phần kiểm tra của Pacioli, không thuộc mẫu in',
    'forms.notesOf': 'Thuyết minh ({form})',
    'forms.showTrace': 'Xem nguồn',
    'forms.hideTrace': 'Ẩn',
    'forms.traceOf': 'Chỉ tiêu {code}: nguồn của từng số',
    'forms.formula': '= {formula}',
    'forms.fromStatement': 'Từ {statement}, {path}: {value}',
    'forms.none': 'Không có số liệu: {reason}',
    'forms.noAccounts': 'Không tài khoản nào có số liệu.',
    'forms.term.prefixes': 'Tài khoản {codes}',
    'forms.term.accounts': 'Tài khoản {accounts}',
    'forms.term.rootTypes': 'Mọi tài khoản loại {types}',
    'forms.term.exclude': 'trừ {codes}',
    'forms.term.byParty': 'theo từng đối tượng',
    'forms.term.subtracted': 'trừ đi',
    'forms.measure.balance': 'số dư cuối',
    'forms.measure.openingBalance': 'số dư đầu',
    'forms.measure.movement': 'phát sinh (nợ − có)',
    'forms.measure.debitMovement': 'phát sinh nợ trong kỳ',
    'forms.measure.creditMovement': 'phát sinh có trong kỳ',
    'forms.side.debit': 'chỉ số dư nợ',
    'forms.side.credit': 'chỉ số dư có',
    'forms.statement.profitAndLoss': 'báo cáo kết quả kinh doanh',
    'forms.statement.balanceSheet': 'bảng cân đối kế toán',
    'forms.statement.cashFlow': 'báo cáo lưu chuyển tiền tệ',
    'forms.statement.changesInEquity': 'báo cáo biến động vốn chủ sở hữu',
    'forms.coverage.title': 'Mức độ bao phủ hệ thống tài khoản',
    'forms.coverage.ok':
      'Mọi tài khoản đều thuộc một chỉ tiêu, một lần, cả hai phía, và không bỏ sót số liệu nào.',
    'forms.coverage.unmapped': 'Tài khoản chưa thuộc chỉ tiêu nào: {count}',
    'forms.coverage.overlapping':
      'Tài khoản thuộc hai chỉ tiêu cùng phía: {count}',
    'forms.coverage.oneSided': 'Tài khoản chỉ được lấy một phía: {count}',
    'forms.coverage.leftOut': 'Số liệu không được đưa vào mẫu: {count}',
    'tax.title': 'Mẫu thuế',
    'tax.none.title': 'Chưa có mẫu thuế nào',
    'tax.tillItems':
      'Quầy chưa bán được các mặt hàng này: thuế đang đặt cho chúng là loại dùng cho mua vào. Hãy nhờ agent của bạn sửa thuế của từng mặt hàng (update_item):',
    'tax.none.what':
      'Mẫu thuế ghi tài khoản và thuế suất của một loại thuế, để dòng hóa đơn tính được thuế đó. Để thêm, hãy nhờ trợ lý của bạn: cho biết loại thuế, thuế suất và tài khoản ghi nhận.',
    'tax.intro':
      'Các mẫu thuế dùng trên dòng hóa đơn: tài khoản và thuế suất từng dòng, nơi sử dụng và lịch sử thay đổi. Ở đây chỉ để xem.',
    'tax.intro.owner': 'Các mức thuế dùng trên dòng hóa đơn, nơi sử dụng và lịch sử thay đổi. Ở đây chỉ để xem.',
    'tax.total': 'Tổng {rate}',
    'tax.frozen.posted': 'Đã khóa: dùng trên chứng từ đã ghi sổ',
    'tax.frozen.order': 'Đã khóa: dùng trên đơn hàng đã xác nhận',
    'tax.frozen.document': 'Đã khóa: dùng trên chứng từ',
    'tax.reserved': 'Tên dành riêng',
    'tax.usedBy': 'Chứng từ sử dụng: {count} (dòng: {lines})',
    'tax.defaultFor': 'Mặc định cho mặt hàng: {count}',
    'tax.show': 'Nơi sử dụng và lịch sử',
    'tax.hide': 'Ẩn',
    'tax.usedByTitle': 'Được dùng bởi',
    'tax.history': 'Lịch sử',
    'tax.noHistory': 'Chưa có thay đổi nào được ghi (mẫu tạo cùng công ty).',
    'tax.kind.TaxTemplateAdded': 'Thêm:',
    'tax.kind.TaxTemplateChanged': 'Sửa:',
    'tax.status.draft': 'nháp',
    'tax.status.posted': 'đã ghi sổ',
    'tax.status.confirmed': 'đã xác nhận',
    'tax.status.closed': 'đã đóng',
    'tax.status.cancelled': 'đã hủy',
    'tax.status.missing': 'không tìm thấy',
    'contacts.title': 'Liên hệ & khách tiềm năng',
    'contacts.tab.contacts': 'Liên hệ',
    'contacts.tab.leads': 'Khách tiềm năng',
    'contacts.party': 'Khách hàng hoặc nhà cung cấp',
    'contacts.companyOnly': 'Chỉ công ty',
    'contacts.company': 'Công ty, như in trên chứng từ',
    'contacts.role.Customer': 'Khách hàng',
    'contacts.role.Supplier': 'Nhà cung cấp',
    'contacts.role.Both': 'Khách hàng và nhà cung cấp',
    'contacts.email': 'Email',
    'contacts.phone': 'Điện thoại',
    'contacts.mobile': 'Di động',
    'contacts.address': 'Địa chỉ',
    'contacts.historyOf': 'Thay đổi liên hệ của {name}',
    'contacts.historyCompany': 'Thay đổi liên hệ của công ty',
    'contacts.noHistory': 'Chưa có thay đổi nào được ghi.',
    'contacts.leadStatus': 'Trạng thái',
    'contacts.noLeads': 'Không có khách tiềm năng nào.',
    'contacts.leadCount.other': '{count} khách tiềm năng',
    'contacts.lead': 'Khách tiềm năng',
    'contacts.customer': 'Khách hàng được tạo',
    'contacts.notCustomer': 'Chưa thành khách hàng',
    'lead.status.Open': 'Mới',
    'lead.status.Replied': 'Đã phản hồi',
    'lead.status.Interested': 'Quan tâm',
    'lead.status.Opportunity': 'Cơ hội',
    'lead.status.Quotation': 'Đã báo giá',
    'lead.status.DonotContact': 'Không liên hệ',
    'lead.status.Converted': 'Đã thành khách hàng',
    // r16: printing (#6), the signed unit (#51), a form that does not tie.
    'print.send': 'In (PDF)',
    'print.draft': 'In bản nháp (PDF, có chữ DRAFT)',
    'print.saved.other':
      'Đã lưu {file} ({count} trang). Máy chủ không lưu lại gì.',
    'print.savedDraft.other':
      'Đã lưu {file} ({count} trang), có chữ DRAFT: chứng từ chưa ghi sổ.',
    'print.fontMissing':
      'Chưa in: chứng từ có ký tự mà phông chữ sẵn có không hiển thị được ({characters}). Thêm phông {font} vào thư mục {folder} rồi in lại. Không bao giờ tạo PDF có ô trống.',
    'print.failed': 'Chưa in: {message}',
    'print.bad': 'Chưa in: tệp nhận được không phải PDF hoàn chỉnh. Thử lại.',
    // issue 120 SG6 (Product/UX S2-1): under the done line, what a
    // Singapore tax invoice still lacks; {lines} as the page lists them.
    'print.sgLacks.lead':
      'Trước khi gửi: Tax Invoice này còn thiếu những mục IRAS yêu cầu:',
    'print.sgLacks.leadCredit':
      'Trước khi gửi: hóa đơn điều chỉnh giảm này còn thiếu những mục IRAS yêu cầu:',
    'print.sgLacks.companyAddress':
      'Địa chỉ của công ty. Agent có thể thêm địa chỉ này; sau đó hãy in lại.',
    'print.sgLacks.partyAddress':
      'Địa chỉ của khách hàng ({party}). Agent có thể thêm địa chỉ này; sau đó hãy in lại.',
    // A posted invoice keeps the addresses it was posted with (issue 50).
    'print.sgLacks.companyAddressFixed':
      'Địa chỉ của công ty. Hóa đơn này được ghi sổ khi chưa có địa chỉ và giữ nguyên các địa chỉ lúc ghi sổ. Agent có thể thêm địa chỉ cho các hóa đơn sau, và điều chỉnh hóa đơn này bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới, để chủ sở hữu duyệt.',
    'print.sgLacks.partyAddressFixed':
      'Địa chỉ của khách hàng ({party}). Hóa đơn này được ghi sổ khi chưa có địa chỉ và giữ nguyên các địa chỉ lúc ghi sổ. Agent có thể thêm địa chỉ cho các hóa đơn sau, và điều chỉnh hóa đơn này bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới, để chủ sở hữu duyệt.',
    // A posted credit note keeps them too: corrected through the accountant.
    'print.sgLacks.companyAddressFixedCredit':
      'Địa chỉ của công ty. Hóa đơn điều chỉnh giảm này được ghi sổ khi chưa có địa chỉ và giữ nguyên các địa chỉ lúc ghi sổ. Agent có thể thêm địa chỉ cho các chứng từ sau; hãy hỏi kế toán cách điều chỉnh chứng từ này.',
    'print.sgLacks.partyAddressFixedCredit':
      'Địa chỉ của khách hàng ({party}). Hóa đơn điều chỉnh giảm này được ghi sổ khi chưa có địa chỉ và giữ nguyên các địa chỉ lúc ghi sổ. Agent có thể thêm địa chỉ cho các chứng từ sau; hãy hỏi kế toán cách điều chỉnh chứng từ này.',
    // Issue 120 SG9a part 2: an SRCA-S invoice's customer has no GST number.
    'print.sgLacks.partyGstNumber':
      'Mã số đăng ký GST của khách hàng ({party}). IRAS yêu cầu Tax Invoice theo cơ chế bên mua kê khai phải ghi mã này. Agent có thể thêm mã này; sau đó hãy in lại.',
    // Issue 120 L26: a posted document the owner's confirm page lists.
    'print.sgLacks.partyGstNumberConfirm':
      'Mã số đăng ký GST của khách hàng ({party}). IRAS yêu cầu Tax Invoice theo cơ chế bên mua kê khai phải ghi mã này. Agent có thể thêm mã này; sau đó hãy in lại. Hoặc chủ sở hữu xác nhận mã số theo chứng từ gốc tại trang Xác nhận UEN trên hóa đơn cũ.',
    'print.sgLacks.partyGstNumberConfirmOwner':
      'Mã số đăng ký GST của khách hàng ({party}). IRAS yêu cầu Tax Invoice theo cơ chế bên mua kê khai phải ghi mã này. Agent có thể thêm mã này; sau đó hãy in lại. Hoặc bạn tự xác nhận mã số theo chứng từ gốc.',
    'print.sgLacks.uncodedPosted.other':
      'Mã GST ở dòng {lines}, nên ô GST hiện “—”. Hóa đơn đã ghi sổ thì không sửa được: agent có thể điều chỉnh bằng một hóa đơn điều chỉnh giảm và một hóa đơn mới, để chủ sở hữu duyệt.',
    'print.sgLacks.uncodedDraft.other':
      'Mã GST ở dòng {lines}: hãy gán mã trước khi ghi sổ hóa đơn.',
    'print.sgLacks.reason':
      'Lý do điều chỉnh giảm. Hóa đơn điều chỉnh giảm này được lưu trước khi Pacioli yêu cầu lý do, nên hãy ghi rõ lý do trên hóa đơn trước khi gửi.',
    'print.sgLacks.gstBeforeDiscount':
      'GST tính trên giá sau chiết khấu. Hóa đơn này được lưu trước khi Pacioli kiểm tra điều này, và GST đã được tính trước chiết khấu. Hãy hỏi kế toán cách điều chỉnh.',
    // A credit note: the invoice it credits was saved before the check.
    'print.sgLacks.gstBeforeDiscountCredit':
      'GST tính trên giá sau chiết khấu. Hóa đơn được điều chỉnh giảm ở đây được lưu trước khi Pacioli kiểm tra điều này, và GST của nó đã được tính trước chiết khấu. Hãy hỏi kế toán cách điều chỉnh.',
    // issue 120 SG6b-2 (Product/UX Q4, Q5, Q6, S3-3): the page's two
    // prints of a Singapore tax invoice; the first is named only when both
    // show. After the simplified print, its own lead; after the full one,
    // the way out when only the customer's address is lacking.
    'print.sgFull': 'In Tax Invoice (PDF)',
    'print.sgSimplified': 'In Tax Invoice rút gọn',
    'print.sgLacks.leadSimplified':
      'Trước khi giao: Tax Invoice rút gọn này còn thiếu những mục IRAS yêu cầu:',
    'print.sgLacks.simplifiedWayOut':
      'Tax Invoice rút gọn không cần địa chỉ khách hàng: nút In Tax Invoice rút gọn in được ngay.',
    'unit.lineStock': '{quantity} giá {rate} theo đơn vị tồn kho',
    'forms.tie.title': 'Mẫu này không khớp: kiểm tra số liệu trước khi nộp.',
    'forms.tie.line':
      '{column}: chỉ tiêu {left} là {leftAmount} và chỉ tiêu {right} là {rightAmount}, chênh lệch {difference}.',
    'forms.tie.missing': 'Thuyết minh này còn thiếu tài khoản có số liệu: kiểm tra trước khi nộp.',
    'forms.loansMade.counted': '{account} được tính là khoản cho vay, ở phải thu khác ({line}). Phần dài hạn do kế toán tách.',
    'forms.loansMade.stays': '{account} vẫn ở đầu tư nắm giữ đến ngày đáo hạn ({line}), vì tên không nói là khoản cho vay. Nếu đúng là cho vay, kế toán chuyển sang phải thu khác ({receivables}).',
    'forms.tie.seeLeftOut': 'Xem số liệu không được đưa vào mẫu ({count})',
    'forms.tie.seeCoverage': 'Xem báo cáo mức độ bao phủ',
    // r17: source files (#36).
    'sources.title': 'Tệp gốc',
    'sources.signed':
      'Các tệp này là một phần nội dung được duyệt: chúng được ký cùng yêu cầu; thêm, thay hoặc xóa một tệp làm yêu cầu duyệt hết hiệu lực.',
    'sources.unsigned':
      'Các tệp đang đính kèm bản nháp. Yêu cầu duyệt này được tạo trước khi tệp được ký, nên chúng không thuộc nội dung được duyệt.',
    // r27: a stale approval's files, approved and current side by side.
    'sources.changedSince':
      'Tệp của bản nháp đã thay đổi kể từ khi yêu cầu duyệt, nên yêu cầu này đã hết hiệu lực. Mỗi tệp thay đổi hiện hai lần: tệp đã duyệt, như khi ký cùng yêu cầu, và tệp hiện tại trên bản nháp.',
    'sources.unchanged': 'Không đổi kể từ khi yêu cầu duyệt',
    'sources.changedFiles': 'Đã thay đổi kể từ khi yêu cầu duyệt',
    'sources.approvedFile': 'Tệp đã duyệt',
    'sources.currentFile': 'Tệp hiện tại',
    'sources.noneApproved': 'Không có: thêm sau khi yêu cầu duyệt.',
    'sources.noneCurrent':
      'Không có: đã xóa khỏi bản nháp sau khi yêu cầu duyệt.',
    'sources.notSigned': 'Chưa ký',
    'sources.notServed':
      'Phiên bản này không còn trên bản nháp, và yêu cầu đã ký nó không thể ghi sổ nữa (bị từ chối, bị thay thế hoặc mất hiệu lực), nên máy chủ không còn cung cấp tệp này.',
    'sources.state.approved':
      'Tệp đã duyệt: phiên bản đã ký cùng yêu cầu, được giữ khi yêu cầu còn có thể ghi sổ.',
    'sources.state.attached': 'Tệp hiện tại: phiên bản đang ở bản nháp.',
    'sources.view': 'Xem',
    'sources.save': 'Lưu',
    'sources.close': 'Đóng',
    'sources.failed': 'Không mở được: {message}',
    'sources.fileChanged':
      'Tệp đang lưu không còn khớp mã băm, nên không hiển thị. Báo cho người quản lý máy chủ; đừng duyệt dựa vào tệp này.',
    'sources.hashMismatch':
      'Tệp nhận được không khớp mã băm, nên không hiển thị.',
    'sources.attached': 'Đính kèm: {note}',
    'sources.attachedAt': 'Đính kèm lúc {at}: {note}',
    'sources.attachedBy': 'Đính kèm bởi {who}: {reason}',
    'sources.attachedAtBy': 'Đính kèm lúc {at} bởi {who}: {reason}',
    'sources.removed': 'Tệp đã gỡ: {count}',
    'sources.size.b': 'byte',
    'sources.size.kb': 'KB',
    'sources.size.mb': 'MB',
    // r18: the company setup page (#25).
    'setup.title': 'Thiết lập công ty',
    'setup.intro':
      'Pacioli chưa có công ty. Tạo tại đây, một lần: quốc gia quyết định tiền tệ, hệ thống tài khoản và năm tài chính, bạn có thể đổi trước khi xác nhận.',
    'setup.companyName': 'Tên công ty',
    'setup.country': 'Quốc gia',
    'setup.currency': 'Tiền tệ',
    'setup.chart': 'Hệ thống tài khoản',
    // #89 v2 (Product/UX S3 2): under the chart field, for the United States.
    'setup.chartNonprofitHelp':
      'Nonprofit (net assets): cho tổ chức 501(c)(3), như tổ chức từ thiện. Tài sản thuần thay cho vốn chủ sở hữu, cùng Báo cáo hoạt động và Báo cáo tình hình tài chính. Bảng lương không tính FUTA, vì tổ chức 501(c)(3) không phải nộp; tổ chức 501(c) loại khác phải nộp FUTA và chưa được hỗ trợ. Không thể đổi hệ thống tài khoản sau này.',
    'setup.fiscalYear': 'Năm tài chính',
    'setup.who': 'Người tạo',
    'setup.token': 'Mã người duyệt',
    'setup.create': 'Tạo công ty…',
    'setup.confirm.title': 'Tạo công ty này?',
    'setup.confirm.send': 'Có, tạo công ty',
    'setup.failed': 'Chưa tạo: {message}',
    'setup.noCurrency':
      'Quốc gia này không có tiền tệ mặc định: nhập mã ba chữ cái.',
    'setup.issue.name': 'Nhập tên công ty.',
    'setup.issue.country': 'Chọn quốc gia.',
    'setup.issue.currency': 'Mã tiền tệ ba chữ cái, ví dụ VND.',
    'setup.issue.currencyWithdrawnEuro':
      '{code} không còn được dùng: {country} dùng đồng euro (EUR) từ ngày 1/1/{year}. Hãy chọn EUR.',
    // issue 168 (task cur2, piece 2): a company kept in a currency no longer in use.
    'currencyWithdrawn.title': 'Sổ sách của công ty này dùng một đồng tiền không còn lưu hành',
    'currencyWithdrawn.euroNow': 'Công ty này ghi sổ bằng {code}. {country} dùng đồng euro từ ngày 1/1/{year}, nên mọi nghiệp vụ từ ngày đó phải ghi bằng euro. Pacioli không đổi được tiền tệ của một công ty: hãy lập một công ty dùng euro, và hỏi kế toán cách chuyển sổ năm {year} sang đó.',
    'currencyWithdrawn.euro': 'Công ty này ghi sổ bằng {code}, đồng tiền mà {country} đã thay bằng euro từ ngày 1/1/{year}. Pacioli không đổi được tiền tệ của một công ty: hãy hỏi kế toán cách chuyển sổ này sang một công ty dùng euro.',
    'currencyWithdrawn.replaced': 'Công ty này ghi sổ bằng {code}, đồng tiền đã bị thu hồi từ {since}; {country} hiện dùng {replacement}. Pacioli không đổi được tiền tệ của một công ty: hãy hỏi kế toán cách chuyển sổ này sang một công ty dùng {replacement}.',
    'currencyWithdrawn.newCompany': 'Lập công ty dùng euro',
    'currencyWithdrawn.dismiss': 'Bỏ qua',
    'setup.issue.currencyWithdrawn':
      '{code} đã bị thu hồi từ {since}, và {country} hiện dùng {replacement}. Hãy chọn {replacement}.',
    'setup.issue.currencyUnknown':
      '{code} không phải là loại tiền mà phần thiết lập biết. Hãy nhập mã ba chữ cái của một quốc gia trong danh sách, ví dụ VND hoặc USD.',
    'setup.issue.currencyRequired':
      '{country} không có đồng tiền riêng. Hãy nhập mã ba chữ cái.',
    'setup.issue.start': 'Nhập ngày đầu năm tài chính.',
    'setup.issue.chart': 'Chọn một hệ thống tài khoản của quốc gia.',
    'setup.issue.token': 'Nhập mã người duyệt.',
    'setup.refused.token': 'Đó không phải mã người duyệt.',
    'setup.refused.agent': 'Đó là mã của agent: agent không tạo công ty.',
    'setup.refused.exists':
      'Công ty đã tồn tại: chỉ thiết lập một lần. Hãy đăng nhập.',
    'setup.refused.notConfigured':
      'Máy chủ chưa cấu hình mã người duyệt; báo người quản lý máy chủ.',
    'setup.refused.invalid': 'Máy chủ từ chối một trường.',
    'setup.countryHelp':
      'Quốc gia đề xuất tiền tệ, hệ thống tài khoản, năm tài chính và định dạng ngày bên dưới; có thể đổi ba mục đầu.',
    'setup.fiscalYearStart': 'Ngày đầu',
    'setup.fiscalYearEnd': 'Ngày cuối',
    'setup.fiscalYearHelp':
      'Nhập một trong hai ngày: ngày kia tự điền, cách nhau một năm.',
    'setup.dateFormat': 'Định dạng ngày',
    'setup.dateFormatHelp': 'Do quốc gia quyết định; không đổi được ở đây.',
    'setup.tokenHelp':
      'Mã người duyệt bạn đã lưu (cũng có trong tệp approver.token ở thư mục dữ liệu). Mã chỉ được giữ trong tab trình duyệt này.',
    'setup.tokenFromAbove':
      'Đã điền từ mã hiển thị ở trên. Mã chỉ được giữ trong tab trình duyệt này.',
    'setup.tokenShownElsewhere':
      'Mã đã được hiển thị (trên /setup hoặc trước khi tải lại trang): hãy nhập mã bạn đã lưu.',
    'setup.confirm.what':
      'Việc này tạo sổ sách của công ty: công ty, hệ thống tài khoản và năm tài chính như dưới đây. Chỉ làm một lần.',
    'setup.issue.end':
      'Không có năm tài chính một năm nào kết thúc vào ngày đó; hãy nhập ngày đầu.',
    'setup.issue.saved': 'Hãy lưu mã người duyệt trước, rồi đánh dấu ô này.',
    'setup.refused.claim':
      'Hãy hiển thị mã người duyệt ở trên trước và lưu lại.',
    'setup.claim.title': 'Mã người duyệt của bạn',
    'setup.claim.once': 'Pacioli chỉ hiển thị mã này một lần.',
    'setup.claim.save':
      'Hãy lưu vào trình quản lý mật khẩu trước khi tiếp tục.',
    'setup.claim.use':
      'Bạn dùng mã này để tạo công ty, rồi đăng nhập và duyệt.',
    'setup.claim.never':
      'Không bao giờ đưa mã cho agent, dán vào cuộc trò chuyện hay lưu ở nơi agent đọc được. Agent có mã này có thể tự duyệt việc của mình.',
    'setup.claim.show': 'Hiển thị mã người duyệt',
    'setup.claim.copy': 'Sao chép',
    'setup.claim.copied': 'Đã sao chép.',
    'setup.claim.copyFailed':
      'Không sao chép được: hãy chọn mã và tự sao chép.',
    'setup.claim.notAgain':
      'Trang này sẽ không hiển thị lại mã. Sau khi tải lại trang, mã không còn nữa: bạn nhập mã đã lưu.',
    'setup.claim.saved': 'Tôi đã lưu mã vào trình quản lý mật khẩu.',
    'setup.claim.shown':
      'Mã người duyệt đã được hiển thị. Hãy nhập mã bạn đã lưu ở dưới.',
    'setup.claim.browserOnly':
      'Mã chỉ hiển thị cho trang này, mở trong trình duyệt trên máy này.',
    'setup.dateFormatExample': '{pattern} (ví dụ {example})',
    'sources.pdf.prev': 'Trang trước',
    'sources.pdf.next': 'Trang sau',
    'sources.pdf.page': 'Trang {n} / {count}',
    'sources.pdf.zoomIn': 'Phóng to',
    'sources.pdf.zoomOut': 'Thu nhỏ',
    'sources.pdf.fit': 'Vừa chiều rộng',
    'sources.pdf.loading': 'Đang mở PDF…',
    'sources.pdf.failed': 'Không đọc được PDF này.',
    'sources.pdf.unreadable':
      'Không hiển thị được PDF này: tệp có thể bị hỏng. Hãy lưu tệp để mở bằng ứng dụng khác.',
    // r20: fixed assets (#37) and prepaid and deferred schedules (#38).
    'nav.closing': 'Khóa sổ',
    'nav.controlFindings': 'Phát hiện kiểm soát',
    'nav.assets': 'Tài sản cố định',
    'nav.schedules': 'Trả trước & chưa thực hiện',
    'tie.account': 'Tài khoản',
    'tie.ledger': 'Sổ cái',
    'tie.difference': 'Chênh lệch',
    'assets.title': 'Sổ tài sản cố định',
    'assets.intro':
      'Tài sản cố định tại một ngày: nguyên giá, hao mòn lũy kế, giá trị còn lại, và đối chiếu với sổ cái.',
    'assets.intro.owner': 'Tài sản dùng lâu năm tại một ngày: giá mua, phần đã khấu hao, phần còn lại, và danh sách này có khớp với sổ của bạn không.',
    'assets.asOf': 'Tại ngày',
    'assets.none':
      'Không có tài sản cố định nào trong sổ tài sản cố định đang xem tại ngày {date}.',
    'assets.ties': 'Sổ tài sản khớp với sổ cái tại ngày {date}.',
    'assets.noTie': 'Sổ tài sản không khớp với sổ cái tại ngày {date}.',
    'assets.noTieHelp':
      'Bên dưới là số dư sổ cái, số theo sổ tài sản và chênh lệch của từng tài khoản: thường do bút toán ghi tay vào tài khoản, không qua sổ tài sản.',
    'assets.asset': 'Tài sản',
    'assets.inService': 'Ngày đưa vào sử dụng',
    'assets.cost': 'Nguyên giá',
    'assets.accumulated': 'Hao mòn lũy kế',
    'assets.nbv': 'Giá trị còn lại',
    'assets.life': 'Thời gian sử dụng: {months} tháng',
    'assets.opening':
      'Đưa vào sổ tại ngày {date}, đã khấu hao {amount} trước đó; còn {months} tháng.',
    'assets.disposed': 'Đã thanh lý ngày {date}:',
    'assets.unposted': 'Khấu hao đến ngày này chưa ghi sổ: {amount}',
    'assets.totals': 'Tổng cộng',
    'assets.totalsHelp': 'Các tài sản chưa thanh lý',
    'assets.tie.title': 'Đối chiếu với sổ cái',
    'assets.tie.register': 'Sổ tài sản',
    'assets.tie.asset': 'Tài khoản nguyên giá',
    'assets.tie.accumulated': 'Tài khoản hao mòn',
    // Task fa4 (issue 246 round 4): accounts with a balance and no asset here.
    'assets.whyFor':
      'Vì sao: {account}',
    'assets.unregistered.line.none':
      '{account}: sổ cái có {amount}, chưa có tài sản nào được đăng ký trên tài khoản này.',
    'assets.unregistered.line.later':
      '{account}: sổ cái có {amount}, {asset} vào sổ tài sản từ ngày {date}.',
    'assets.unregistered.line.laterSeveral':
      '{account}: sổ cái có {amount}, các tài sản đã đăng ký của tài khoản này vào sổ tài sản sau, sớm nhất từ ngày {date}.',
    'assets.unregistered.line.credit':
      '{account}: sổ cái có số dư bên Có {amount}, chưa có tài sản nào được đăng ký trên tài khoản này.',
    'assets.unregistered.line.wrongSide':
      '{account}: sổ cái có {amount} ngược bên.',
    'assets.unregistered.state.none':
      'Không khớp: chưa đăng ký tài sản',
    'assets.unregistered.state.later':
      'Không khớp: chưa vào sổ tài sản',
    'assets.unregistered.state.wrongSide':
      'Không khớp: số dư ngược bên',
    'assets.unregistered.help':
      'Hãy nhờ trợ lý rà soát các tài khoản này và đăng ký những tài sản đủ điều kiện. Chỉ đối chiếu được bút toán với tài sản sau khi tài sản đã được đăng ký. Đất và tài sản đang xây dựng hiện chưa đăng ký được, nên tài khoản của chúng vẫn hiện ở đây.',
    // Task fa2b (issue 246 round 2b): matching posted entries naming no asset.
    'assets.match.banner.agreesTitle':
      'Sổ tài sản cố định khớp với sổ cái tại ngày {date}, nhưng chưa thể dựa vào.',
    'assets.match.state.reconciled': 'Khớp',
    'assets.match.state.assetDiffers': 'Không khớp',
    'assets.match.state.unreconciled':
      'Không khớp: có bút toán không ghi tên tài sản',
    'assets.match.state.contradicted': 'Không khớp',
    'assets.match.state.indeterminate': 'Khớp, nhưng chưa thể dựa vào',
    'assets.match.line.asset':
      '{account}: nguyên giá trong sổ tài sản cố định chênh với sổ cái {difference}.',
    'assets.match.line.unreconciled':
      '{account}: sổ tài sản cố định chênh với sổ cái {difference}, đúng bằng số của các bút toán đã ghi sổ không ghi tên tài sản.',
    'assets.match.line.contradicted':
      '{account}: sổ tài sản cố định chênh với sổ cái {difference}, và các bút toán không ghi tên tài sản không giải thích được.',
    'assets.match.line.indeterminate':
      '{account}: sổ cái và sổ tài sản cố định khớp nhau, nhưng có bút toán không ghi tên tài sản nên không rõ tài sản nào giữ bao nhiêu.',
    'assets.match.line.lapsed.other': '{count} đối chiếu không còn hiệu lực.',
    'assets.match.reviewLink.other':
      'Rà soát {count} bút toán không ghi tên tài sản',
    'assets.match.why': 'Vì sao',
    'assets.match.loadFailed':
      'Không kiểm tra được các bút toán không ghi tên tài sản và các đối chiếu.',
    'assets.match.retry': 'Thử lại',
    'assets.match.section.title':
      '{account}: bút toán không ghi tên tài sản và đối chiếu',
    'assets.match.entries.title': 'Bút toán không ghi tên tài sản',
    'assets.match.col.date': 'Ngày',
    'assets.match.col.entry': 'Bút toán',
    'assets.match.col.remaining': 'Chưa đối chiếu',
    'assets.match.col.suggestion': 'Gợi ý của Pacioli',
    'assets.match.col.action': 'Rà soát',
    'assets.match.fit.exact': 'Khớp lịch khấu hao {month} của {asset}',
    'assets.match.fit.split': 'Lịch khấu hao {month} của {count} tài sản',
    'assets.match.fit.reversal': 'Ghi giảm một bút toán của {asset}',
    'assets.match.fit.ambiguous':
      '{count} tài sản cùng khớp: Pacioli không xác định được',
    'assets.match.fit.none': 'Không lịch khấu hao nào khớp',
    'assets.match.mixed':
      'Ghi trước ngày số dư đầu kỳ của một tài sản đưa vào sau: có thể là lịch sử của tài sản đó.',
    'assets.match.not.OPENING_ENTRY':
      'Bút toán số dư đầu kỳ mở sổ: lịch sử của tài sản, đã nằm trong số dư đầu kỳ của chúng. Không đối chiếu.',
    'assets.match.not.HAND_BOOKED_DISPOSAL':
      'Bút toán ghi Có tài khoản tài sản cố định, có vẻ là ghi giảm tài sản, loại này chưa đối chiếu được. Để nguyên, hoặc hỏi kế toán.',
    'assets.match.not.NOT_JOURNAL_ENTRY':
      'Chỉ đối chiếu được bút toán nhật ký.',
    'assets.match.not.MATCH_LAPSED':
      'Đối chiếu của bút toán này không còn hiệu lực: hãy hủy đối chiếu đó trước, rồi rà soát lại.',
    'assets.match.not.partial':
      'Đã đối chiếu một phần: {matched} cho {assets}. Còn {remaining} chưa ghi tên tài sản. Muốn thay đổi, hãy hủy đối chiếu đó rồi đối chiếu lại toàn bộ bút toán.',
    'assets.match.noEligible':
      'Không tài sản nào trên {account} nhận được bút toán này: xem lý do trong Chi tiết.',
    'assets.match.review': 'Rà soát',
    'assets.match.details': 'Chi tiết',
    'assets.match.close': 'Đóng',
    'assets.match.confirm': 'Xác nhận đối chiếu',
    'assets.match.saving': 'Đang lưu…',
    'assets.match.cancel': 'Hủy',
    'assets.match.takeBack': 'Hủy đối chiếu',
    'assets.match.review.title': 'Rà soát {entry}',
    'assets.match.review.detailsTitle': '{entry}: chi tiết',
    'assets.match.review.reference': 'chứng từ {ref} ngày {date}',
    'assets.match.review.asPosted': 'Như đã ghi sổ',
    'assets.match.review.debit': 'Nợ {amount}',
    'assets.match.review.credit': 'Có {amount}',
    'assets.match.review.scope':
      'Đối chiếu là về phần {entry} chưa ghi tên tài sản trên {account}: {amount}, sau khi bù trừ các dòng của nó trên tài khoản đó. Bản thân bút toán không thay đổi; Pacioli kiểm tra lại bút toán và sổ đã ghi của nó khi bạn xác nhận.',
    'assets.match.review.partial':
      'Đối chiếu một phần: {left} vẫn chưa ghi tên tài sản và vẫn được liệt kê.',
    'assets.match.review.suggestion':
      'Gợi ý của Pacioli, đã điền sẵn để bạn kiểm tra. Chưa có gì được tính cho đến khi bạn xác nhận.',
    'assets.match.review.ambiguous':
      '{assets} cùng khớp. Pacioli không xác định được, nên không điền sẵn.',
    'assets.match.review.none':
      'Không lịch khấu hao nào khớp số tiền này. Lịch khấu hao {month} của từng tài sản được hiển thị để tham khảo; chỉ chọn khi bạn biết chắc.',
    'assets.match.review.matchTo': 'Đối chiếu cho',
    'assets.match.review.asset': 'Tài sản {n}',
    'assets.match.review.amount': 'Số tiền {n}',
    'assets.match.review.choose': 'Chọn tài sản',
    'assets.match.review.option': '{name} ({asset}): khấu hao {month} {amount}',
    'assets.match.review.remove': 'Bỏ tài sản {n}',
    'assets.match.review.removeShort': 'Bỏ',
    'assets.match.review.add': 'Thêm tài sản khác',
    'assets.match.review.notOffered.other': 'Không được đề xuất ({count})',
    'assets.match.review.duplicate':
      '{name} đã có khấu hao ghi cho {month}: {entries}.',
    'assets.match.review.recheck': 'Tôi đã kiểm tra {entry} như hiện tại.',
    'assets.match.review.byMatch': 'một đối chiếu',
    'assets.match.review.duplicateCheck':
      'Tôi đã kiểm tra: {entry} không phải ghi lần hai cho {month} của các tài sản này.',
    'assets.match.review.closed':
      'Ngày {date} thuộc kỳ đã khóa. Không có gì được ghi sổ và {entry} không thay đổi, nhưng sổ tài sản cố định của kỳ đó sẽ khác với các bản đã in hoặc xuất trước.',
    'assets.match.review.note': 'Ghi chú: lý do, và chứng từ cho thấy điều đó',
    'assets.match.review.noteHelp':
      'Ít nhất {min} ký tự. Được lưu cùng đối chiếu.',
    'assets.match.review.yourName':
      'Được ghi là quyết định của chính {name}. Bạn hoặc người duyệt được chỉ định có thể hủy đối chiếu sau.',
    'assets.match.review.suggestionOnly':
      'Gợi ý của Pacioli (chưa được quyết định):',
    'assets.match.review.eligibleLine':
      '{name}: khấu hao {month} {schedule}; đã ghi {booked}; giá trị còn lại {nbv}',
    'assets.match.posted.party': 'đối tượng {v}',
    'assets.match.posted.costCenter': 'bộ phận {v}',
    'assets.match.posted.project': 'dự án {v}',
    'assets.match.posted.donorRestriction': 'hạn chế của nhà tài trợ {v}',
    'assets.match.posted.allocationSchedule': 'lịch phân bổ {v}',
    'assets.match.posted.fixedAsset': 'tài sản {v}',
    'assets.match.sum.now': 'Hiện chưa ghi tên tài sản',
    'assets.match.sum.allocated': 'Phân bổ ở đây',
    'assets.match.sum.left': 'Còn chưa ghi tên tài sản sau đó',
    'assets.match.impact.title': 'Thay đổi đối với {name}',
    'assets.match.impact.accumulated':
      'Hao mòn lũy kế tại {date}: {before} → {after}',
    'assets.match.impact.nbv': 'Giá trị còn lại: {before} → {after}',
    'assets.match.impact.booked':
      'Tổng khấu hao đã ghi: {before} → {after} (tối đa: {cap})',
    'assets.match.impact.schedule': 'Lịch khấu hao {month}: {amount}',
    'assets.match.err.title':
      'Chưa ghi nhận gì. Hãy sửa các mục sau rồi xác nhận lại:',
    'assets.match.err.asset': 'Chọn một tài sản.',
    'assets.match.err.twice':
      'Tài sản này đã có ở một dòng khác: mỗi tài sản chỉ một số tiền.',
    'assets.match.err.notEligible':
      'Tài sản này hiện không nhận được bút toán: hãy chọn tài sản khác.',
    'assets.match.err.noLonger':
      '{name} không còn nhận được bút toán này: hãy chọn tài sản khác hoặc bỏ dòng.',
    'assets.match.err.shape':
      'Nhập số tiền bằng chữ số, dùng dấu chấm trước phần thập phân (tối đa {n}): ví dụ 2000000 hoặc -2000000.',
    'assets.match.err.decimals':
      'Tối đa {n} chữ số thập phân theo đơn vị tiền của công ty.',
    'assets.match.err.zero':
      'Số 0 không đối chiếu gì: hãy nhập số tiền, hoặc bỏ dòng.',
    'assets.match.err.signDepreciation':
      '{entry} ghi khấu hao, nên mỗi số tiền là số dương.',
    'assets.match.err.signReversal':
      '{entry} ghi giảm khấu hao, nên mỗi số tiền là số âm (có dấu trừ).',
    'assets.match.err.overCap':
      'Như vậy khấu hao của {name} sẽ lên {after}, vượt nguyên giá trừ giá trị thu hồi ({cap}).',
    'assets.match.err.belowFloor':
      'Như vậy sẽ ghi giảm nhiều hơn khấu hao đã ghi cho {name} kể từ khi bắt đầu ({booked}).',
    'assets.match.err.over':
      'Tổng là {total}, nhiều hơn {remaining} mà {entry} chưa ghi tên tài sản.',
    'assets.match.err.acknowledge':
      'Hãy đánh dấu là đã kiểm tra các bút toán khác của tháng, hoặc bỏ tài sản đó.',
    'assets.match.err.recheck':
      'Hãy đánh dấu là đã kiểm tra {entry} như hiện tại: bút toán đã thay đổi từ lúc bạn mở.',
    'assets.match.err.changedStale':
      'Chưa tải được thông tin mới của {entry}: hãy bấm Thử lại ở trên trước, rồi kiểm tra trước khi xác nhận.',
    'assets.match.err.note':
      'Nêu lý do và chứng từ cho thấy điều đó, ít nhất {min} ký tự.',
    'assets.match.refused.nothing': 'Chưa ghi nhận gì.',
    'assets.match.refused.nameMismatch':
      'Chưa ghi nhận gì. Đăng nhập của chủ doanh nghiệp ghi quyết định dưới tên {name}, tên mà chủ doanh nghiệp đã đặt. Hãy quyết định với tên {name}, hoặc để người kia dùng đăng nhập người duyệt của chính họ.',
    'assets.match.refused.forbidden':
      'Chưa ghi nhận gì. Chỉ chủ doanh nghiệp hoặc người duyệt được chỉ định mới đối chiếu hoặc hủy đối chiếu được.',
    'assets.match.refused.changed':
      '{entry} đã thay đổi từ lúc bạn mở: sổ đã ghi của bút toán trong Pacioli nay đã khác, hoặc bút toán đã được đối chiếu hay bị hủy trong lúc đó. Nội dung bên dưới là như hiện tại: hãy kiểm tra trước khi xác nhận lại.',
    'assets.match.refused.changedStale':
      '{entry} đã thay đổi từ lúc bạn mở, và chưa tải được thông tin mới của bút toán. Chưa ghi nhận gì. Nội dung bên dưới có thể chưa cập nhật: hãy bấm Thử lại ở trên, rồi kiểm tra trước khi xác nhận.',
    'assets.match.refused.NEEDS_PERSON':
      'Chưa ghi nhận gì. Đối chiếu là việc rà soát của một người: chủ doanh nghiệp hoặc người duyệt được chỉ định ghi nhận.',
    'assets.match.refused.NOTE_TOO_SHORT':
      'Chưa ghi nhận gì. Nêu lý do và chứng từ cho thấy điều đó, ít nhất 10 ký tự.',
    'assets.match.refused.REQUIRED':
      'Chưa ghi nhận gì. Hãy đọc lại bút toán và nêu ít nhất một tài sản và số tiền.',
    'assets.match.refused.UNKNOWN_ACKNOWLEDGEMENT':
      'Chưa ghi nhận gì. Chỉ cảnh báo trùng tháng mới chấp nhận được: hãy tải lại trang rồi thử lại.',
    'assets.match.refused.NOT_EXACT_MONEY':
      'Chưa ghi nhận gì. Một số tiền có nhiều chữ số thập phân hơn đơn vị tiền của công ty: hãy sửa lại.',
    'assets.match.refused.ZERO_AMOUNT':
      'Chưa ghi nhận gì. Số 0 không đối chiếu gì: hãy nhập số tiền hoặc bỏ dòng.',
    'assets.match.refused.DUPLICATE_ASSET':
      'Chưa ghi nhận gì. {asset} được nêu hai lần: mỗi tài sản một số tiền.',
    'assets.match.refused.MIXED_SIGNS':
      'Chưa ghi nhận gì. Mọi số tiền phải cùng dấu với {entry}: dương cho khấu hao, âm cho bút toán ghi giảm.',
    'assets.match.refused.OVER_REMAINING':
      'Chưa ghi nhận gì. Tổng số tiền nhiều hơn phần {entry} chưa ghi tên tài sản ({remaining}).',
    'assets.match.refused.NOT_FOUND':
      'Chưa ghi nhận gì. Bút toán hoặc một tài sản không còn tồn tại.',
    'assets.match.refused.NOT_MATCHABLE':
      'Chưa ghi nhận gì. {entry} không đối chiếu được (bút toán số dư đầu kỳ, hoặc ghi giảm tài sản ghi tay). Để nguyên, hoặc hỏi kế toán.',
    'assets.match.refused.NOTHING_TO_MATCH':
      'Chưa ghi nhận gì. {entry} hiện không còn phần nào chưa ghi tên tài sản.',
    'assets.match.refused.MATCH_EXISTS':
      'Chưa ghi nhận gì. {entry} đã có đối chiếu trên tài khoản này: hãy hủy nó trước, kèm ghi chú, rồi đối chiếu lại.',
    'assets.match.refused.NOT_ON_ACCOUNT':
      'Chưa ghi nhận gì. Hao mòn của {asset} nằm trên tài khoản khác: hãy chọn tài sản trên tài khoản này.',
    'assets.match.refused.BEFORE_OPENING':
      'Chưa ghi nhận gì. {asset} được đưa vào sổ với số dư đầu kỳ đã bao gồm ngày của {entry}: đó là lịch sử của nó, không phải khấu hao sau đó.',
    'assets.match.refused.BEFORE_IN_SERVICE':
      'Chưa ghi nhận gì. {asset} chưa đưa vào sử dụng vào ngày của {entry}.',
    'assets.match.refused.ASSET_DISPOSED':
      'Chưa ghi nhận gì. {asset} đã có bút toán ghi giảm được ghi sổ, đối chiếu không thay đổi được điều đó. Hãy hủy bút toán ghi giảm trước, hoặc hỏi kế toán.',
    'assets.match.refused.DEPRECIATION_DRAFT_PENDING':
      'Chưa ghi nhận gì. {asset} có khấu hao trong bản nháp chưa ghi sổ ({drafts}). Hãy ghi sổ hoặc bỏ bản nháp trước: nếu không, bản nháp đó sẽ ghi trùng cùng một tháng.',
    'assets.match.refused.ASSET_DRAFT_PENDING':
      'Chưa ghi nhận gì. {asset} có trong một bản nháp chưa ghi sổ ({drafts}), chẳng hạn bút toán ghi giảm. Hãy ghi sổ hoặc bỏ bản nháp trước.',
    'assets.match.refused.OVER_DEPRECIATED':
      'Chưa ghi nhận gì. Như vậy khấu hao của {asset} sẽ vượt nguyên giá trừ giá trị thu hồi, hoặc thấp hơn phần đã ghi kể từ khi bắt đầu. Hãy kiểm tra số tiền, hoặc hủy đối chiếu liên quan trước.',
    'assets.match.refused.DUPLICATE_PERIOD':
      'Chưa ghi nhận gì. {asset} đã có khấu hao ghi trong tháng đó ({entries}).',
    'assets.match.refused.NOTHING_TO_UNDO':
      'Chưa ghi nhận gì. {who} đã hủy đối chiếu của {entry} trước đó, lúc {when}. Hiện {entry} không có đối chiếu nào trên tài khoản này.',
    'assets.match.refused.nothingThere':
      'Chưa ghi nhận gì. Hiện {entry} không có đối chiếu nào trên tài khoản này.',
    'assets.match.refused.MATCH_CHANGED':
      'Chưa ghi nhận gì. Đối chiếu của {entry} mà bạn mở đã được hủy trước đó. Sau đó {who} đã đối chiếu {entry} với {assets}, lúc {when}.',
    'assets.match.refused.MATCH_REQUIRED':
      'Chưa ghi nhận gì. Yêu cầu không nêu cần hủy đối chiếu nào của {entry}: hãy sao chép ghi chú, tải lại trang rồi hủy đối chiếu lại.',
    'assets.match.refused.then.lapsed': 'Đối chiếu đó không còn hiệu lực.',
    'assets.match.refused.then.takeBack':
      'Muốn hủy đối chiếu mới này, hãy bấm Hủy đối chiếu tại dòng của nó.',
    'assets.match.refused.then.trySee': 'Hãy bấm Thử lại để xem đối chiếu đó.',
    'assets.match.refused.then.tick':
      'Nếu {entry} không phải ghi lần hai, hãy đánh dấu đã kiểm tra rồi xác nhận lại.',
    'assets.match.refused.then.tryTick':
      'Hãy bấm Thử lại, rồi kiểm tra các bút toán đó trước khi xác nhận.',
    'assets.match.noAnswer.match':
      'Không nhận được trả lời từ máy chủ, nên chưa biết đối chiếu {entry} của bạn đã được ghi nhận hay chưa. Hãy bấm Làm mới và xem lại {entry} trước khi thử lại.',
    'assets.match.noAnswer.back':
      'Không nhận được trả lời từ máy chủ, nên chưa biết đối chiếu của {entry} đã được hủy hay chưa. Hãy bấm Làm mới và xem lại đối chiếu đó trước khi thử lại.',
    'assets.match.noAnswer.gone':
      '{entry} không còn trong danh sách chưa ghi tên tài sản ở đây. Lúc bạn xác nhận, máy chủ không trả lời, nên đối chiếu của bạn có thể đã được ghi nhận: hãy tìm {entry} trong mục Bút toán đã đối chiếu.',
    'assets.match.noAnswer.notNow':
      'Hiện không đối chiếu được {entry} ở đây: chi tiết bên dưới là như hiện tại. Lúc bạn xác nhận, máy chủ không trả lời, nên đối chiếu của bạn có thể đã được ghi nhận: hãy tìm {entry} trong mục Bút toán đã đối chiếu.',
    'assets.match.noAnswer.backGone':
      'Đối chiếu của {entry} đã được hủy. Lúc bạn hủy, máy chủ không trả lời, nên có thể là do bạn, hoặc do người khác hủy trong lúc đó.',
    'assets.match.recorded.gone':
      '{entry} không còn trong danh sách chưa ghi tên tài sản ở đây. Đối chiếu của bạn đã được ghi nhận, nhưng hiện không còn được tính: đã bị hủy, hoặc dữ liệu làm căn cứ đã thay đổi.',
    'assets.match.recorded.notNow':
      'Hiện không đối chiếu được {entry} ở đây: chi tiết bên dưới là như hiện tại. Đối chiếu của bạn đã được ghi nhận, nhưng hiện không còn được tính: đã bị hủy, hoặc dữ liệu làm căn cứ đã thay đổi.',
    'assets.match.said.matched': 'Đã đối chiếu {entry} cho {assets}.',
    'assets.match.said.partial':
      'Đã đối chiếu {allocated} của {entry} cho {assets}; còn {left} chưa ghi tên tài sản.',
    'assets.match.said.gone':
      '{entry} không còn được liệt kê ở đây: đã bị hủy, đã được đối chiếu, hoặc nay đã ghi tên tài sản. Chưa ghi nhận gì.',
    'assets.match.said.notNow':
      '{entry} đã thay đổi trong lúc đó và hiện không đối chiếu được ở đây: chi tiết bên dưới là như hiện tại. Chưa ghi nhận gì.',
    'assets.match.said.back':
      'Đã hủy đối chiếu của {entry}. Bút toán lại không ghi tên tài sản.',
    'assets.match.said.backPartial':
      'Đã hủy đối chiếu {amount} của {entry}: số tiền đó lại không ghi tên tài sản.',
    'assets.match.noAnswer.fix': 'Hãy sửa các mục sau rồi xác nhận lại:',
    'assets.match.noAnswer.notMatched':
      'Theo lần làm mới này, {entry} hiện không có đối chiếu nào ở đây. Bạn có thể xác nhận lại.',
    'assets.match.noAnswer.notTaken':
      'Đến lần làm mới này, đối chiếu của {entry} vẫn còn, nên khi đó chưa được hủy. Bạn có thể hủy lại.',
    'assets.match.standing.go': 'Đến đối chiếu hiện tại của {entry}',
    'assets.match.standing.mark': 'Đối chiếu hiện tại',
    'assets.match.said.backCounting':
      'Đã hủy đối chiếu của {entry}. Lúc đó đối chiếu đã có hiệu lực trở lại, nên khấu hao đã ghi thay đổi. {changes}.',
    'assets.match.said.backStopped':
      'Đã hủy đối chiếu của {entry}. Đối chiếu đã hết hiệu lực từ sau khi bạn mở, nên khấu hao đã ghi không thay đổi.',
    'assets.match.said.change': '{name}: từ {before} thành {after}',
    'assets.match.said.backLapsed':
      'Đã hủy đối chiếu không còn hiệu lực của {entry}.',
    'assets.match.matched.title': 'Bút toán đã đối chiếu',
    'assets.match.matched.by': '{who} đối chiếu lúc {when}',
    'assets.match.matched.partial': 'Một phần: còn {left} chưa ghi tên tài sản',
    'assets.match.matched.duplicate': 'Đã chấp nhận trùng tháng',
    'assets.match.matched.closedBadge': 'Kỳ đã khóa',
    'assets.match.matched.closed':
      'Đối chiếu trong kỳ đã khóa: sổ tài sản cố định của kỳ đó khác với các bản đã in hoặc xuất trước.',
    'assets.match.back.note': 'Vì sao hủy? Ít nhất 10 ký tự.',
    'assets.match.back.send': 'Hủy đối chiếu',
    'assets.match.history.title.other': 'Các quyết định trước ({count})',
    'assets.match.history.matched':
      '{when}, {who}: đối chiếu {entry} cho {assets}',
    'assets.match.history.unmatched':
      '{when}, {who}: hủy đối chiếu của {entry}',
    'assets.match.lapsed.title': 'Đối chiếu không còn hiệu lực',
    'assets.match.lapsed.current':
      'Việc một đối chiếu còn hiệu lực hay không được kiểm tra theo sổ sách hiện tại, không theo ngày đã chọn ở trên: danh sách này là hiện tại.',
    'assets.match.lapsed.stale':
      'Danh sách này có thể đã cũ: vừa rồi không kiểm tra lại được theo sổ sách. Việc một đối chiếu còn hiệu lực hay không được kiểm tra theo sổ sách hiện tại, không theo ngày đã chọn ở trên. Hãy thử lại để kiểm tra.',
    'assets.match.lapsed.nowAmount':
      'Hiện {amount} của {entry} chưa ghi tên tài sản trên {account}.',
    'assets.match.lapsed.nowCancelled':
      '{entry} hiện không còn số nào trên {account}: đã bị hủy.',
    'assets.match.lapsed.nowNotListed':
      '{entry} không được liệt kê là chưa ghi tên tài sản trên {account} tại ngày này.',
    'assets.match.lapsed.cancelled':
      'Đối chiếu {entry} với {assets} trên {account} không còn hiệu lực: {entry} đã bị hủy. Hiện bút toán không được tính cho tài sản nào. Chủ doanh nghiệp hoặc người duyệt được chỉ định có thể hủy đối chiếu để xóa thông báo này.',
    'assets.match.lapsed.changed':
      'Đối chiếu {entry} với {assets} trên {account} không còn hiệu lực: số tiền của {entry} trên {account} đã thay đổi từ lúc đối chiếu. Bút toán lại được liệt kê là không ghi tên tài sản; hãy rà soát và đối chiếu lại nếu vẫn thuộc các tài sản đó.',
    'assets.match.lapsed.assetRemoved':
      'Đối chiếu {entry} với {assets} trên {account} không còn hiệu lực: {asset} không còn trong sổ tài sản cố định. Chủ doanh nghiệp hoặc người duyệt được chỉ định có thể hủy đối chiếu để xóa thông báo này.',
    'assets.match.lapsed.notOnAccount':
      'Đối chiếu {entry} với {assets} trên {account} không còn hiệu lực: tài khoản hao mòn của {asset} không còn là {account}. Chủ doanh nghiệp hoặc người duyệt được chỉ định có thể hủy đối chiếu để xóa thông báo này.',
    'assets.match.lapsed.beforeOpening':
      'Đối chiếu {entry} với {assets} trên {account} không còn hiệu lực: số dư đầu kỳ của {asset} nay đã bao gồm ngày {date}, nên tính thêm bút toán sẽ tính hai lần. Chủ doanh nghiệp hoặc người duyệt được chỉ định có thể hủy đối chiếu để xóa thông báo này.',
    'assets.match.lapsed.beforeInService':
      'Đối chiếu {entry} với {assets} trên {account} không còn hiệu lực: {asset} nay có ngày đưa vào sử dụng sau ngày {date}. Chủ doanh nghiệp hoặc người duyệt được chỉ định có thể hủy đối chiếu để xóa thông báo này.',
    'assets.match.lapsed.afterDisposal':
      'Đối chiếu {entry} với {assets} trên {account} không còn hiệu lực: {entry} ghi sau ngày ghi giảm {asset}. Chủ doanh nghiệp hoặc người duyệt được chỉ định có thể hủy đối chiếu để xóa thông báo này.',
    'assets.match.sources.title': 'Khấu hao của tài sản đến từ đâu',
    'assets.match.sources.split':
      'Số dư đầu kỳ {opening} · Bút toán ghi tên tài sản {linked} · Do người đối chiếu {matched}',
    'assets.match.sources.match': '{entry} ({date}): {amount}, {who} đối chiếu',
    'assets.match.sources.lapsed':
      'Một đối chiếu {entry} với tài sản này không còn hiệu lực.',
    'assets.match.sources.see': 'Xem {account}',
    'assets.match.orphan.title':
      'Đối chiếu không còn hiệu lực trên tài khoản mà sổ tài sản cố định này không liệt kê',
    'assets.match.orphan.line':
      '{account}: không tài sản nào trong sổ tài sản cố định đang xem dùng tài khoản này.',
    'assets.match.orphan.section':
      'Không tài sản nào trong sổ tài sản cố định đang xem dùng {account}. Các đối chiếu dưới đây không còn hiệu lực trong sổ sách hiện tại. Chủ doanh nghiệp hoặc người duyệt được chỉ định có thể hủy đối chiếu.',
    'assets.match.checking': 'Đang kiểm tra các đối chiếu không còn hiệu lực…',
    'assets.match.backDone':
      'Đã hủy đối chiếu. Không còn đối chiếu nào hết hiệu lực cần rà soát ở đây.',
    'assets.match.backTaken': 'Đã hủy đối chiếu.',
    'assets.match.checkedNone': 'Không có đối chiếu hết hiệu lực nào cần xem lại ở đây.',
    'assets.match.backStale':
      'Đã hủy đối chiếu. Không tải lại được danh sách đối chiếu không còn hiệu lực, nên danh sách có thể chưa đầy đủ. Hãy thử lại.',
    'assets.match.ineligible.BEFORE_OPENING':
      '{name}: được đưa vào sổ với số dư đầu kỳ ngày {date}; bút toán này thuộc lịch sử đó.',
    'assets.match.ineligible.BEFORE_IN_SERVICE':
      '{name}: đưa vào sử dụng ngày {date}, sau bút toán này.',
    'assets.match.ineligible.ASSET_DISPOSED':
      '{name}: đã có bút toán ghi giảm được ghi sổ ({date}); đối chiếu không thay đổi được điều đó.',
    'assets.match.ineligible.DEPRECIATION_DRAFT_PENDING':
      '{name}: có khấu hao trong bản nháp chưa ghi sổ; hãy ghi sổ hoặc bỏ bản nháp trước.',
    'assets.match.ineligible.ASSET_DRAFT_PENDING':
      '{name}: có trong một bản nháp chưa ghi sổ, chẳng hạn bút toán ghi giảm; hãy ghi sổ hoặc bỏ bản nháp trước.',
    'assets.match.ineligible.unknown': '{name}: không nhận được bút toán này.',
    'assets.status.notInService': 'Chưa sử dụng',
    'assets.status.inService': 'Đang sử dụng',
    'assets.status.fullyDepreciated': 'Đã khấu hao hết',
    'assets.status.disposed': 'Đã thanh lý',
    'schedules.title': 'Chi phí trả trước và doanh thu chưa thực hiện',
    'schedules.intro':
      'Các lịch phân bổ tại một ngày: số mỗi tháng, số đã ghi sổ, số còn lại, và đối chiếu với sổ cái.',
    'schedules.none': 'Không có lịch phân bổ nào tại ngày {date}.',
    'schedules.ties':
      'Số còn lại của các lịch phân bổ khớp với sổ cái tại ngày {date}.',
    'schedules.noTie':
      'Số còn lại của các lịch phân bổ không khớp với sổ cái tại ngày {date}.',
    'schedules.noTieHelp':
      'Bên dưới là số dư sổ cái, số còn lại theo lịch và chênh lệch của từng tài khoản: thường do bút toán ghi tay vào tài khoản, không qua lịch phân bổ.',
    // issue 255 (balances with no schedule), issues 282 and 283.
    'schedules.without': 'Số dư trả trước hoặc nhận trước chưa có lịch phân bổ tại ngày {date}',
    'schedules.changed': 'Lịch phân bổ thay đổi do chứng từ bị hủy hoặc trả lại',
    'schedules.schedule': 'Lịch phân bổ',
    'schedules.months': 'Các tháng',
    'schedules.total': 'Tổng số',
    'schedules.monthly': 'Mỗi tháng',
    'schedules.posted': 'Đã ghi sổ',
    'schedules.remaining': 'Còn lại',
    'schedules.source': 'Chứng từ gốc:',
    'schedules.opening': 'Đưa vào sổ tại ngày {date} với số còn lại.',
    'schedules.unposted': 'Đã đến kỳ nhưng chưa ghi sổ: {amount}',
    'schedules.monthsEnded': 'Đã qua: {ended}/{months} tháng',
    'schedules.tie.title': 'Đối chiếu với sổ cái',
    'schedules.tie.balance': 'Tài khoản số dư',
    'schedules.kind.prepaid': 'Chi phí trả trước',
    'schedules.kind.deferred': 'Doanh thu chưa thực hiện',
    // r20: loyalty (#16), pricing rules and coupons (#15), a lead (#13).
    'nav.pricing': 'Chính sách giá',
    'nav.loyalty': 'Khách hàng thân thiết',
    'lists.showDisabled': 'Hiện cả mục đã tắt',
    'lists.enabled': 'Đang bật',
    'lists.disabled': 'Đã tắt',
    'lists.usedOf': 'Đã dùng {used}/{max}',
    'lists.usedNoLimit': 'Đã dùng {used}, không giới hạn',
    'loyalty.title': 'Chương trình khách hàng thân thiết',
    'loyalty.intro':
      'Điểm khách hàng tích được trên hóa đơn và giá trị mỗi điểm. Điểm của từng khách hàng nằm ở trang liên hệ của họ.',
    'loyalty.none': 'Chưa có chương trình nào.',
    'loyalty.dates': 'Tích điểm từ–đến',
    'loyalty.pointValue': 'Giá trị mỗi điểm',
    'loyalty.expiry': 'Hạn dùng điểm',
    'loyalty.expiryDays': '{days} ngày kể từ khi tích',
    'loyalty.noExpiry': 'Không hết hạn',
    'loyalty.customers': 'Số khách hàng tham gia',
    'loyalty.uses': 'Đã dùng',
    'loyalty.expenseAccount': 'Hạch toán khi đổi điểm vào',
    'loyalty.tiers': 'Hạng',
    'loyalty.tierUnnamed': '(không tên)',
    'loyalty.tier': '{points} điểm cho mỗi 1,00 tổng hóa đơn, từ {from}',
    'loyalty.customerTitle': 'Điểm thân thiết: {party}',
    'loyalty.contact': 'Thông tin liên hệ',
    'loyalty.notEnrolled':
      'Khách hàng này không tham gia chương trình nào và không có điểm.',
    'loyalty.program': 'Chương trình',
    'loyalty.noProgram': 'hiện không có',
    'loyalty.redeemable': 'Có thể đổi tại ngày {date}',
    'loyalty.worth': 'Trị giá {amount}',
    'loyalty.invoice': 'Hóa đơn',
    'loyalty.date': 'Ngày',
    'loyalty.points': 'Điểm',
    'loyalty.tierName': 'Hạng',
    'loyalty.lastDay': 'Ngày cuối dùng được',
    'loyalty.uncovered':
      '{points} khách hàng này đã dùng không còn được hóa đơn nào tặng: một hóa đơn đã bị hủy hoặc trả lại sau khi điểm của nó được dùng. Số điểm này đã dùng cho {sales} và không bị trừ vào điểm khách hàng được tặng sau này.',
    'loyalty.invoiceTotal': 'Tổng hóa đơn',
    'loyalty.redeemedValue': 'Giá trị điểm đã đổi',
    'loyalty.state.active': 'Có thể đổi',
    'loyalty.state.expired': 'Đã hết hạn',
    'loyalty.state.redeemed': 'Đã đổi',
    'loyalty.state.later': 'Sau ngày này',
    'loyalty.state.takenBack': 'Đã lấy lại',
    'loyalty.state.notRedeemable': 'Không đổi được',
    'loyalty.returnOf': 'Trả hàng của {sale}',
    'loyalty.basis':
      'Số tiền và giá trị mỗi điểm tính theo đồng tiền ghi sổ. Hóa đơn bằng đồng tiền khác được quy đổi theo tỷ giá của chính hóa đơn đó.',
    'loyalty.foreign.title':
      'Điểm của các hóa đơn bằng đồng tiền khác không khớp với quy tắc của chương trình',
    'loyalty.foreign.amount': '{total} là {books} trên sổ.',
    'loyalty.foreign.points':
      'Điểm từ hóa đơn này: {points}. Theo quy tắc: {right}.',
    'loyalty.foreign.unknown':
      'Các hạng của chương trình đã thay đổi sau hóa đơn này, nên không tính lại được số điểm đúng.',
    'loyalty.foreign.used':
      '{count} điểm trong số này đã được dùng cho các hóa đơn đã ghi sổ. Không cần điều chỉnh sổ sách: sổ ghi đúng số tiền khách hàng thực trả. Nếu bạn muốn khách hàng trả lại phần chênh lệch, hãy hỏi kế toán trước.',
    'loyalty.foreign.failed':
      'Không kiểm tra được điểm của các hóa đơn bằng đồng tiền khác.',
    'loyalty.foreign.accountant':
      'Nếu kế toán của bạn có tách riêng doanh thu cho số điểm chưa dùng, hãy báo cho họ về các hóa đơn này.',
    'loyalty.foreign.open': 'Mở từng khách hàng để xem các hóa đơn và điều chỉnh điểm.',
    'loyalty.foreign.why':
      'Các phiên bản trước tính điểm theo số tiền bằng đồng tiền của hóa đơn; điểm đã tích không tự thay đổi.',
    'loyalty.foreign.left':
      'Điểm còn lại từ hóa đơn này sau khi trả hàng: {points}. Theo quy tắc: {right}.',
    'loyalty.foreign.none':
      'Hóa đơn này không tích điểm nào; theo quy tắc là {right}. Có thể vì lý do khác, chẳng hạn chương trình đang tắt lúc đó, nên hãy kiểm tra trước.',
    'loyalty.foreign.showMore': 'Hiện thêm (còn {count})',
    'loyalty.foreign.customers.other': '{count} khách hàng',
    'loyalty.state.corrected': 'Điều chỉnh',
    'loyalty.foreign.sales.other': '{count} hóa đơn.',
    'loyalty.foreign.only': 'Chỉ hiện các hóa đơn này',
    'loyalty.foreign.allEntries': 'Hiện tất cả bút toán',
    'loyalty.foreign.usedStay':
      'Các điểm vượt quy tắc đã dùng trên hóa đơn đã ghi sổ và được giữ nguyên.',
    'loyalty.correct.open': 'Điều chỉnh điểm',
    'loyalty.correct.title': 'Điều chỉnh điểm của {sale}',
    'loyalty.correct.what':
      'Hóa đơn này hiện còn {now} điểm. Mức điều chỉnh là {points}, sau đó còn {left} điểm.',
    'loyalty.correct.used':
      '{count} điểm vượt quy tắc được giữ nguyên vì đã dùng trên các hóa đơn đã ghi sổ.',
    'loyalty.correct.expired':
      'Các điểm này chỉ dùng được đến {date}. Khách hàng không còn dùng được nữa.',
    'loyalty.correct.documents':
      'Ghi trên {documents}, để các lần trả hàng và hủy sau này vẫn đúng.',
    'loyalty.correct.why':
      'Tôi đã kiểm tra: lúc đó chương trình đang bật, và hóa đơn không được tích điểm là do đồng tiền của hóa đơn.',
    'loyalty.correct.needWhy': 'Hãy kiểm tra trước, rồi đánh dấu ô này.',
    'loyalty.correct.reason': 'Lý do (lưu cùng lần điều chỉnh)',
    'loyalty.correct.needReason': 'Hãy nêu lý do.',
    'loyalty.correct.send': 'Điều chỉnh điểm',
    'loyalty.correct.nothing': '{sale} không còn gì để điều chỉnh.',
    'loyalty.correct.changed':
      'Số điểm đã thay đổi từ khi bạn mở trang này. Hãy xem số mới rồi thử lại.',
    'loyalty.correct.done':
      'Đã điều chỉnh: {sale} còn lại {points} điểm. Lưu với mã {id}. Nếu kế toán của bạn có tách riêng doanh thu cho số điểm chưa dùng, hãy gửi cho họ số đã điều chỉnh.',
    'loyalty.correct.part':
      'Điều chỉnh điểm của {document}, thuộc một lần điều chỉnh: tổng cộng {total}',
    'loyalty.correct.ownerOnly':
      'Chỉ chủ sở hữu mới điều chỉnh được số điểm này.',
    'loyalty.pointsLink': 'Điểm thân thiết',
    'loyalty.entryCount.other': '{count} bút toán',
    'pricing.title': 'Chính sách giá và mã giảm giá',
    'pricing.intro':
      'Các mức giảm giá áp dụng cho hóa đơn: mặt hàng, mức giảm, độ ưu tiên và thời hạn của từng chính sách, cùng các mã giảm giá và số lần đã dùng.',
    'pricing.tab.rules': 'Chính sách giá',
    'pricing.tab.coupons': 'Mã giảm giá',
    'pricing.noRules': 'Chưa có chính sách giá nào.',
    'pricing.noCoupons': 'Chưa có mã giảm giá nào.',
    'pricing.rule': 'Chính sách',
    'pricing.items': 'Mặt hàng',
    'pricing.discount': 'Mức giảm',
    'pricing.priority': 'Ưu tiên',
    'pricing.valid': 'Hiệu lực',
    'pricing.couponOnly': 'Cần mã giảm giá',
    'pricing.quantity': 'Số lượng {from} – {to}',
    'pricing.amount': 'Số tiền {from} – {to}',
    'pricing.discount.rate': 'Đơn giá {value}',
    'pricing.discount.percentage': 'Giảm {value}%',
    'pricing.discount.amount': 'Giảm {value} mỗi đơn vị',
    'pricing.validity.always': 'Luôn áp dụng',
    'pricing.validity.valid': 'Đang áp dụng',
    'pricing.validity.notYet': 'Chưa đến hạn',
    'pricing.validity.ended': 'Đã hết hạn',
    'pricing.ruleCount.other': '{count} chính sách giá',
    'pricing.couponCount.other': '{count} mã giảm giá',
    'pricing.coupon': 'Mã',
    'pricing.uses': 'Lượt dùng',
    'pricing.remaining': 'Còn lại',
    'pricing.usedUp': 'Đã dùng hết',
    'pricing.noLimit': 'Không giới hạn',
    'lead.customer': 'Khách hàng tạo từ đầu mối',
    'lead.notConverted': 'Chưa chuyển thành khách hàng',
    'pricing.quantityFrom': 'Số lượng từ {from}',
    'pricing.quantityTo': 'Số lượng đến {to}',
    'pricing.amountFrom': 'Số tiền từ {from}',
    'pricing.amountTo': 'Số tiền đến {to}',
    // r21 add: loyalty as at a date (#16).
    'loyalty.recordedAsOf': 'Ghi nhận đến ngày {date}',
    'loyalty.recordedHelp': 'Các bút toán đến ngày đó, kể cả điểm đã hết hạn.',
    'loyalty.balanceNow':
      'Số dư của khách hàng trên sổ hiện nay, kể cả các bút toán ngày sau: {points}.',
    'loyalty.notRedeemable':
      '{points} điểm đã ghi nhận không thể đổi tại ngày {date}: đã hết hạn vào ngày đó, hoặc được giữ cho một lần đổi điểm ngày sau.',
    'loyalty.badDate': 'Ngày không hợp lệ.',
    // r22: stock (#18).
    'nav.stock': 'Kho',
    'nav.stockBalance': 'Tồn kho',
    'nav.stockLedger': 'Sổ kho',
    'nav.stockLedger.owner': 'Sổ kho',
    'nav.stockTie': 'Đối chiếu sổ cái',
    'field.movementType': 'Loại phiếu',
    'field.backReference': 'Từ chứng từ',
    'partial.stockNoPosting':
      'Chứng từ kho này được ghi trước khi bút toán của nó được ký; không hiển thị phần hạch toán.',
    'stock.balance.title': 'Tồn kho',
    'stock.balance.intro':
      'Số lượng và giá trị của từng mặt hàng tại từng kho tại một ngày.',
    'stock.balance.none': 'Không có hàng tồn tại ngày {date}.',
    'stock.ledger.title': 'Sổ kho',
    'stock.ledger.title.owner': 'Sổ kho',
    'stock.ledger.intro':
      'Mọi bút toán kho theo thứ tự tính giá: nhập hoặc xuất, giá trị tăng giảm, và số dư sau đó.',
    'stock.ledger.intro.owner': 'Mọi lần nhập và xuất kho theo thứ tự, kèm giá trị và số còn lại sau đó.',
    'stock.ledger.none': 'Không có bút toán kho.',
    'stock.ledger.range': '{from} – {to}: {count} bút toán',
    'stock.ledger.toOnly': 'Đến {to}: {count} bút toán',
    'stock.tie.title': 'Đối chiếu kho với sổ cái',
    'stock.tie.intro':
      'Giá trị hàng tồn so với số dư sổ cái của các tài khoản hàng tồn kho, tại một ngày.',
    'stock.tie.ties':
      'Giá trị hàng tồn bằng số dư các tài khoản hàng tồn kho tại ngày {date}.',
    'stock.tie.noTie':
      'Giá trị hàng tồn và số dư các tài khoản hàng tồn kho chênh lệch {difference} tại ngày {date}.',
    'stock.tie.noTieHelp':
      'Thường do bút toán ghi tay vào tài khoản kho, hoặc số dư đưa vào mà không có bút toán kho.',
    'stock.tie.stockValue': 'Giá trị hàng tồn',
    'stock.tie.ledger': 'Tài khoản hàng tồn kho (sổ cái)',
    'stock.tie.difference': 'Chênh lệch (giá trị hàng tồn − sổ cái)',
    'stock.tie.kept':
      'Giá vốn cần kiểm tra',
    'stock.tie.keptHelp':
      'Các chứng từ này đã tính giá vốn theo hàng của chứng từ bị hủy sau đó. Có thể là do chủ ý. Các lần bán sau của mặt hàng sẽ tự bù lại phần chênh lệch, nên đừng sửa bằng bút toán. Nếu không còn hàng tồn, số tiền đó nằm lại trên tài khoản hàng tồn kho cho đến khi nhập thêm hàng. Hãy hỏi kế toán của bạn trước khi hết năm. Danh sách có thể thiếu: khi tính giá bình quân, hoặc sau khi hủy phiếu nhập kho hàng bán trả lại.',
    'stock.tie.keptRow':
      '{doc}, {date}: {item}, giá vốn {cost}. Đã hủy: {cancelled}.',
    'stock.tie.accounts': 'Các tài khoản hàng tồn kho',
    'stock.col.location': 'Kho',
    'stock.col.value': 'Giá trị',
    'stock.col.date': 'Ngày',
    'stock.col.valueChange': 'Giá trị nhập/xuất',
    'stock.entry.discountInStock':
      'Chiết khấu của hóa đơn mua hàng trên hàng còn tồn kho',
    'stock.entry.notedInStock':
      'Chứng từ trả lại hàng mua cho hàng còn tồn kho: hàng giữ nguyên giá trị',
    'controlFindings.title': 'Có thể bị trùng',
    'controlFindings.billExact': 'Có vẻ là cùng một hóa đơn với {others}: {what}.',
    'controlFindings.billLikely': 'Có thể là cùng một hóa đơn với {others}: cùng nhà cung cấp và tổng tiền, ngày cách nhau không quá một tuần.',
    'controlFindings.payment': 'Có thể là cùng một khoản thanh toán với {others}: cùng nhà cung cấp và số tiền, chi cách nhau không quá 3 ngày, và còn tiền chưa phân bổ cho hóa đơn.',
    'controlFindings.by.einvoice': 'cùng hóa đơn điện tử (mã số thuế người bán, ký hiệu và số hóa đơn)',
    'controlFindings.by.peppol': 'cùng chứng từ Peppol',
    'controlFindings.by.billNumber': 'cùng số hóa đơn của nhà cung cấp',
    'controlFindings.suppliers':
      'Chúng thuộc các hồ sơ nhà cung cấp khác nhau có cùng mã số thuế ({suppliers}): nhà cung cấp có thể đã bị nhập hai lần.',
    'controlFindings.afterBatch':
      'Đây chỉ là cảnh báo: không thay đổi nội dung bạn phê duyệt. Nếu bị trùng, đừng ghi sổ hai lần: Từ chối sẽ trả lại cả lô, và agent có thể yêu cầu lại mà không có chứng từ này; hoặc hủy hay trả lại chứng từ đã ghi sổ.',
    'controlFindings.batch':
      'Chứng từ trong lô có thể bị trùng ({count}), mỗi chứng từ được đánh dấu bên dưới:',
    'controlFindings.batchSummary.other':
      '{count} chứng từ có thể bị trùng (xem các chứng từ bên dưới).',
    'controlFindings.andSeparator': ' và ',
    'controlFindings.unavailable':
      'Chưa kiểm tra được chứng từ này xem có trùng lặp không, nên không có cảnh báo không có nghĩa là mọi thứ đều ổn.',
    'controlFindings.unavailableBatchAll':
      'Chưa kiểm tra được các chứng từ trong lô này xem có trùng lặp không, nên không có cảnh báo không có nghĩa là mọi thứ đều ổn.',
    'controlFindings.unavailableBatchSome':
      'Chưa kiểm tra được các chứng từ sau xem có trùng lặp không, nên không có cảnh báo không có nghĩa là mọi thứ đều ổn:',
    'controlFindings.checkByHand':
      'Xem sổ chi tiết công nợ của {party} quanh ngày này',
    'controlFindings.after': 'Đây chỉ là cảnh báo: không thay đổi nội dung bạn phê duyệt. Nếu bị trùng, đừng ghi sổ hai lần: từ chối bản nháp, hoặc hủy hay trả lại chứng từ đã ghi sổ.',
    // Issue 237 round 3: the Control findings page and the notes for every kind.
    'controlFindings.kind.DUPLICATE_BILL': 'Hóa đơn có thể bị trùng',
    'controlFindings.kind.DUPLICATE_PAYMENT': 'Khoản thanh toán có thể bị trùng',
    'controlFindings.kind.UNSUPPORTED_MANUAL_JE': 'Bút toán thủ công không kèm chứng từ',
    'controlFindings.kind.UNUSUAL_PAIR': 'Cặp tài khoản lần đầu dùng chung',
    'controlFindings.kind.PRICE_CREEP': 'Giá mua tăng',
    'controlFindings.noteTitle.UNSUPPORTED_MANUAL_JE': 'Bút toán này không kèm chứng từ',
    'controlFindings.noteTitle.UNUSUAL_PAIR': 'Các tài khoản này chưa từng được dùng chung',
    'controlFindings.noteTitle.PRICE_CREEP': 'Giá này đã tăng',
    'controlFindings.noteBody.UNSUPPORTED_MANUAL_JE': 'Không có gì cho thấy bút toán này từ đâu ra. Hãy nhờ trợ lý đính kèm chứng từ gốc (hóa đơn, biên nhận, hợp đồng) trước khi bạn phê duyệt: sau khi ghi sổ thì không thể đính kèm thêm.',
    'controlFindings.noteBody.UNUSUAL_PAIR': 'Trong năm qua chưa có bút toán nào ghi các tài khoản này với nhau. Hãy kiểm tra bút toán có hạch toán đúng tài khoản không.',
    'controlFindings.noteBody.PRICE_CREEP': 'Nhà cung cấp tính giá một mặt hàng trên hóa đơn này cao hơn các hóa đơn trước. Đây chỉ là cảnh báo: hãy so với các hóa đơn đó và hỏi nhà cung cấp nếu không như dự kiến.',
    'controlFindings.seeAll': 'Xem mọi phát hiện của {month}',
    'controlFindings.seeMonth': 'Xem phát hiện của {month} (chứng từ đã ghi sổ)',
    'controlFindings.note.pairs': 'Bút toán này: {pairs}.',
    'controlFindings.note.price': '{item} giá {price}, cao hơn {rise}% so với {baseline}, {since}.',
    'controlFindings.page.alsoListed': 'Cũng có trong mục',
    'controlFindings.page.sign.history': 'Các lần xác nhận trước',
    'controlFindings.dismissedLine': 'Đã được {by} kiểm tra và bỏ qua ngày {when} ({category}): {note}',
    'controlFindings.otherSummary': 'Chứng từ có phát hiện khác: {count} (xem các chứng từ bên dưới).',
    'controlFindings.marker.SELF_APPROVED': 'do chính người lập phê duyệt',
    'controlFindings.marker.POSTED_LATE': 'ghi sổ hơn 10 ngày sau ngày chứng từ, sang tháng sau',
    'controlFindings.marker.UNUSUAL_PREPARER': 'do người gần đây không lập bút toán thủ công nào lập',
    'controlFindings.marker.UNUSUAL_PAIR': 'ghi các tài khoản với nhau mà năm qua chưa dùng chung',
    'controlFindings.marker.SELDOM_USED_ACCOUNT': 'dùng một tài khoản ít khi dùng',
    'controlFindings.marker.PERIOD_END': 'ghi ngày trong 3 ngày cuối tháng',
    'controlFindings.marker.ROUND_AMOUNT': 'số tiền chẵn',
    'controlFindings.marker.LITTLE_DESCRIPTION': 'diễn giải dưới 10 ký tự',
    'controlFindings.category.notDuplicate': 'Không bị trùng',
    'controlFindings.category.expectedPrice': 'Giá đúng như dự kiến',
    'controlFindings.category.supportElsewhere': 'Chứng từ được lưu ở nơi khác',
    'controlFindings.category.correctAsBooked': 'Hạch toán đúng',
    'controlFindings.category.somethingElse': 'Lý do khác (ghi rõ trong ghi chú)',
    'controlFindings.page.title': 'Phát hiện kiểm soát',
    'controlFindings.page.intro': 'Những gì các phép kiểm tra tìm thấy trong kỳ: chứng từ có thể bị trùng, bút toán thủ công không kèm chứng từ, cặp tài khoản lần đầu dùng chung và giá mua tăng. Bỏ qua những gì bạn đã kiểm tra, rồi xác nhận đã rà soát. Trang này không ghi sổ, không phê duyệt và không chặn điều gì.',
    'controlFindings.page.introViewer': 'Những gì các phép kiểm tra tìm thấy trong kỳ: chứng từ có thể bị trùng, bút toán thủ công không kèm chứng từ, cặp tài khoản lần đầu dùng chung và giá mua tăng, cùng câu trả lời và các lần xác nhận rà soát của chủ doanh nghiệp và người phê duyệt. Bạn chỉ xem được trang này, không thay đổi được.',
    'controlFindings.page.back': 'Cuối tháng',
    'controlFindings.page.period': '{from} đến {to}',
    'controlFindings.page.filter': 'Hiện phát hiện',
    'controlFindings.page.status.all': 'Tất cả ({count})',
    'controlFindings.page.status.open': 'Đang mở ({count})',
    'controlFindings.page.status.dismissed': 'Đã bỏ qua ({count})',
    'controlFindings.page.status.resolved': 'Đã giải quyết ({count})',
    'controlFindings.page.badge.open': 'Đang mở',
    'controlFindings.page.badge.dismissed': 'Đã bỏ qua',
    'controlFindings.page.badge.resolved': 'Đã giải quyết',
    'controlFindings.page.listTitle': 'Phát hiện, {period}',
    'controlFindings.page.none': 'Các phép kiểm tra không tìm thấy gì trong kỳ này.',
    'controlFindings.page.noneWithStatus': 'Không có phát hiện nào ở trạng thái này trong kỳ.',
    'controlFindings.page.line.billExact': '{documents} có vẻ là cùng một hóa đơn: {what}.',
    'controlFindings.page.line.billLikely': '{documents} có thể là cùng một hóa đơn: cùng nhà cung cấp và tổng tiền, cách nhau không quá một tuần.',
    'controlFindings.page.line.payment': '{documents} có thể là cùng một khoản thanh toán: cùng nhà cung cấp và số tiền, trả cách nhau không quá 3 ngày.',
    'controlFindings.page.line.unsupported': '{document}, {amount}: không kèm chứng từ.',
    'controlFindings.page.line.pair': '{document}: {pairs}.',
    'controlFindings.page.pair': 'Nợ {debit}, Có {credit}',
    'controlFindings.page.line.price': '{document}: {item} của {party} giá {price}, cao hơn {rise}% so với {baseline}, {since}.',
    'controlFindings.page.since.recent': 'giá gần đây',
    'controlFindings.page.since.year': 'giá đầu năm',
    'controlFindings.page.changes.added': '{count} mới ({documents})',
    'controlFindings.page.changes.removed': '{count} không còn ({documents})',
    'controlFindings.page.changes.now.open': '{count} mở lại ({documents})',
    'controlFindings.page.changes.now.dismissed': '{count} đã bỏ qua ({documents})',
    'controlFindings.page.changes.now.resolved': '{count} đã giải quyết ({documents})',
    'controlFindings.page.samePerson.approver': 'Bạn đã phê duyệt {document}: hồ sơ sẽ ghi lại điều này.',
    'controlFindings.page.samePerson.drafter': 'Bạn đã lập {document}: hồ sơ sẽ ghi lại điều này.',
    'controlFindings.page.samePerson.both': 'Bạn đã lập và phê duyệt {document}: hồ sơ sẽ ghi lại điều này.',
    'controlFindings.page.dismissedBy': '{by} đã bỏ qua ngày {when}: {category}.',
    'controlFindings.page.resolvedBy': 'Đã giải quyết bằng {documents}.',
    'controlFindings.page.earlier': 'Một phát hiện với {documents} đã được {by} bỏ qua ngày {when}; phát hiện này có thêm chứng từ khác nên được mở lại.',
    'controlFindings.page.form.dismiss': 'Bỏ qua',
    'controlFindings.page.form.undo': 'Hủy việc bỏ qua',
    'controlFindings.page.form.category': 'Bạn thấy gì',
    'controlFindings.page.form.choose': 'Chọn một',
    'controlFindings.page.form.categoryRequired': 'Hãy chọn điều bạn thấy.',
    'controlFindings.page.form.note': 'Lý do bỏ qua',
    'controlFindings.page.form.undoNote': 'Lý do hủy việc bỏ qua',
    'controlFindings.page.form.noteHelp': 'Ít nhất {min} ký tự. Ghi chú được lưu cùng phát hiện, kèm tên bạn và thời điểm, và không thể sửa.',
    'controlFindings.page.form.noteShort': 'Hãy viết ít nhất {min} ký tự.',
    'controlFindings.page.form.sendDismiss': 'Bỏ qua phát hiện này',
    'controlFindings.page.form.sendUndo': 'Hủy việc bỏ qua',
    'controlFindings.page.form.cancel': 'Hủy',
    'controlFindings.page.form.saidDismissed': 'Đã bỏ qua: {documents}.',
    'controlFindings.page.form.saidUndone': 'Đã mở lại: {documents}.',
    'controlFindings.page.sign.title': 'Xác nhận đã rà soát',
    'controlFindings.page.sign.titleViewer': 'Các lần xác nhận rà soát',
    'controlFindings.page.sign.counts': '{all} phát hiện trong {period}: {open} đang mở, {dismissed} đã bỏ qua, {resolved} đã giải quyết.',
    'controlFindings.page.sign.outOfDate': 'Lần xác nhận gần nhất ({when}) đã cũ: {changes}.',
    'controlFindings.page.sign.note': 'Bạn đã rà soát những gì',
    'controlFindings.page.sign.noteRequired': 'Hãy ghi bạn đã rà soát những gì.',
    'controlFindings.page.sign.confirm': 'Xác nhận sẽ ghi lại rằng bạn đã rà soát {count} phát hiện này như hiện tại, kèm tên bạn và thời điểm.',
    'controlFindings.page.sign.confirmOpen': 'Xác nhận sẽ ghi lại rằng bạn đã rà soát {count} phát hiện này như hiện tại, kèm tên bạn và thời điểm. {open} phát hiện đang mở vẫn mở.',
    'controlFindings.page.sign.send': 'Xác nhận',
    'controlFindings.page.sign.said': 'Đã xác nhận: {period}.',
    'controlFindings.page.sign.conflict': 'Các phát hiện đã thay đổi kể từ khi bạn xem: {changes}. Ghi chú của bạn vẫn giữ: hãy xem lại danh sách rồi xác nhận.',
    'controlFindings.page.sign.conflictAnswers': 'có người đã trả lời một phát hiện',
    'controlFindings.page.sign.past': '{by} đã xác nhận ngày {when}',
    'controlFindings.page.sign.changedSince': 'Đã thay đổi kể từ đó: {changes}.',
    'controlFindings.page.sign.details': 'Chi tiết hồ sơ',
    'controlFindings.page.sign.detailsBody': 'Mã tóm tắt {digest}, phiên bản quy tắc {version}, xác nhận với tư cách {kind}.',
    'controlFindings.page.cannot.noSeriesOrNumber': 'Hóa đơn không có ký hiệu hoặc số: {count}. Không thể kiểm tra trùng chính xác.',
    'controlFindings.page.cannot.noSupplierTaxCode': 'Hóa đơn của nhà cung cấp không có mã số thuế: {count}. Không thể kiểm tra trùng chính xác.',
    'controlFindings.page.cannot.noSupplierBillNumber': 'Hóa đơn không có số hóa đơn của nhà cung cấp: {count}. Không thể kiểm tra trùng chính xác.',
    'controlFindings.page.cannot.tooLittleHistory': 'Bút toán có dưới 90 ngày sổ sách trước đó: {count}. Không thể so với năm qua.',
    'controlFindings.page.cannot.noPostingTime': 'Bút toán không ghi lại thời điểm ghi sổ: {count}. Không thể kiểm tra có ghi sổ muộn không.',
    'controlFindings.page.cannot.genericItem': 'Dòng hóa đơn dùng mặt hàng chung: {count}. Không thể so giá.',
    'controlFindings.page.population.title': 'Những gì đã được kiểm tra',
    'controlFindings.page.population.bills': 'Hóa đơn: {count} (và {drafts} bản nháp)',
    'controlFindings.page.population.payments': 'Khoản thanh toán: {count}',
    'controlFindings.page.population.entries': 'Bút toán thủ công: {count}, trong đó {supported} có chứng từ',
    'controlFindings.page.population.lines': 'Dòng hóa đơn được so giá: {count}',
    // Task fa3 (issue 246 round 3): depreciation a draft may book twice.
    'fixedAssetWarning.title': 'Khấu hao có thể bị ghi sổ hai lần',
    'fixedAssetWarning.titleBasis':
      'Khấu hao trong bản nháp này không còn khớp với sổ tài sản',
    'fixedAssetWarning.unlinked':
      'Các bút toán không gắn tài sản cố định nào đang có {amount} trên tài khoản này. Nếu trong đó có khấu hao của {assets}, bản nháp này ghi khấu hao đó lần thứ hai.',
    'fixedAssetWarning.unlinkedMaybe':
      'Các bút toán không gắn tài sản cố định nào đang có {amount} trên tài khoản này. Nếu trong đó có khấu hao của {assets}, bản nháp này có thể ghi khấu hao đó lần thứ hai; không thể biết chắc, vì bản nháp có thể đã tính một phần (xem bên dưới).',
    'fixedAssetWarning.inBatch':
      '{amount} trong số đó nằm trong các bản nháp của lô này, chưa ghi sổ: chúng được ghi sổ theo cùng quyết định.',
    'fixedAssetWarning.entry': '{date}: {amount}',
    'fixedAssetWarning.entryInBatch':
      '{date}: {amount}, trong lô này, chưa ghi sổ',
    'fixedAssetWarning.entryPartial':
      '{date}: {amount} vẫn chưa gắn tài sản ({unnamed}, trong đó đối chiếu đã nhận {matched})',
    'fixedAssetWarning.showMore': 'Hiện thêm bút toán ({count})',
    'fixedAssetWarning.showFewer': 'Ẩn bớt bút toán',
    'fixedAssetWarning.beyond':
      'Thêm bút toán ({count}) trong Sổ tài sản cố định',
    'fixedAssetWarning.basis.needs':
      '{asset}: bản nháp này ghi {drafted}, nhưng lịch khấu hao cần {due} đến {date}: {schedule} theo lịch khấu hao, trừ {booked} đã ghi sổ hoặc đã lập nháp cho tài sản này đến {date} ngoài bản nháp này.',
    'fixedAssetWarning.basis.nothing':
      '{asset}: bản nháp này ghi {drafted}, nhưng đến {date} tài sản này không cần ghi thêm: lịch khấu hao đạt {schedule}, và {booked} đã được ghi sổ hoặc lập nháp đến {date} ngoài bản nháp này.',
    'fixedAssetWarning.basis.beyond':
      '{asset}: bản nháp này ghi {drafted}, nhưng đến {date} tài sản này không cần ghi thêm: {booked} đã được ghi sổ hoặc lập nháp đến {date} ngoài bản nháp này, nhiều hơn {beyond} so với {schedule} theo lịch khấu hao.',
    'fixedAssetWarning.basis.notInService':
      '{asset}: bản nháp này ghi {drafted}, nhưng tài sản chỉ đưa vào sử dụng từ {inService}, nên đến {date} chưa có khấu hao.',
    'fixedAssetWarning.basis.openingCovers':
      '{asset}: bản nháp này ghi {drafted}, nhưng số dư đầu kỳ ngày {opening} đã bao gồm đến {date}, nên không cần ghi thêm.',
    'fixedAssetWarning.basis.disposed':
      '{asset}: bản nháp này ghi {drafted}, nhưng tài sản đã thanh lý ngày {disposalDate} ({entry}), nên không cần ghi thêm.',
    'fixedAssetWarning.basis.disposalDrafted':
      '{asset}: bản nháp này ghi {drafted}, nhưng việc ghi giảm tài sản đã được lập nháp cho ngày {disposalDate} ({entry}) và bản nháp đó đã ghi khấu hao đến ngày đó, nên ở đây không cần ghi thêm.',
    'fixedAssetWarning.basis.laterPart':
      '{asset}: bản nháp này ghi {drafted}, nhưng chỉ cần ghi {due}: đến {date} còn {left}, và khấu hao ghi ngày sau (nêu bên dưới) đã gồm {held} trong số đó.',
    'fixedAssetWarning.basis.laterAll':
      '{asset}: bản nháp này ghi {drafted}, nhưng không cần ghi thêm: đến {date} còn {left}, và khấu hao ghi ngày sau (nêu bên dưới) đã gồm toàn bộ số đó.',
    'fixedAssetWarning.basis.laterOver':
      '{asset}: bản nháp này ghi {drafted}, nhưng không cần ghi thêm: đến {date} còn {left}, nhưng tính cả khấu hao ghi ngày sau (nêu bên dưới) thì số đã ghi vượt lịch khấu hao {beyond}.',
    'fixedAssetWarning.basis.why':
      'Đã có thay đổi sau khi lập bản nháp này: một đối chiếu hết hiệu lực, một bút toán gắn tài sản được ghi sổ, lập nháp hoặc hủy, hoặc thông tin tài sản đã đổi. Các bản nháp đang mở có gắn tài sản, ghi ngày đến ngày của bản nháp này, được tính là đã ghi.',
    'fixedAssetWarning.basis.whyLater':
      'Đã có thay đổi sau khi lập bản nháp này (một đối chiếu hết hiệu lực, một bút toán gắn tài sản được ghi sổ, lập nháp hoặc hủy, hoặc thông tin tài sản đã đổi), hoặc khi lập khấu hao đã tính cả khấu hao của tài sản ghi ngày sau bản nháp này (nêu bên dưới), như cách các phiên bản Pacioli trước đây đã làm. Các bản nháp đang mở có gắn tài sản, ghi ngày đến ngày của bản nháp này, được tính là đã ghi.',
    'fixedAssetWarning.basis.unnamedAlso':
      'Tài khoản này cũng có bút toán không gắn tài sản cố định nào.',
    'fixedAssetWarning.wayOut.label': 'Cần làm gì',
    'fixedAssetWarning.wayOut.factDrafts':
      'Các bản nháp khấu hao ghi ngày sau bản nháp này có gắn {assets} ({entries}): khi còn bản nháp nào trong số đó mở thì không ghi được đối chiếu.',
    'fixedAssetWarning.wayOut.factPosted':
      'Khấu hao của {assets} ghi ngày sau bản nháp này đã được ghi sổ ({entries}). Khi lập lại khấu hao tháng, các bút toán đó sẽ được tính đến.',
    'fixedAssetWarning.wayOut.factDraftsCounted':
      'Các bản nháp khấu hao ghi ngày sau bản nháp này có gắn {assets} ({entries}). Khi lập lại khấu hao tháng, các bản nháp đó sẽ được tính đến.',
    'fixedAssetWarning.wayOut.checkEntries':
      'Trước hết hãy kiểm tra các khoản không ghi tên tài sản cố định nêu trên là của tài sản nào, hoặc về việc gì.',
    'fixedAssetWarning.wayOut.ifNotTheirs.approval':
      'Nếu không khoản nào là khấu hao của {assets} thì có thể phê duyệt bản nháp này.',
    'fixedAssetWarning.wayOut.ifNotTheirs.batch':
      'Nếu không khoản nào là khấu hao của {assets} thì lưu ý này không phải là lý do để từ chối lô.',
    'fixedAssetWarning.wayOut.ifNotTheirs.draft':
      'Nếu không khoản nào là khấu hao của {assets} thì bản nháp này có thể giữ nguyên.',
    'fixedAssetWarning.wayOut.ifTheirs.reject.approval':
      'Nếu có khoản như vậy, hãy từ chối yêu cầu này và làm tiếp các bước sau. Từ chối không hủy bản nháp.',
    'fixedAssetWarning.wayOut.ifTheirs.reject.batch':
      'Nếu có khoản như vậy, hãy từ chối lô này và làm tiếp các bước sau. Cả lô được trả lại, không bản nháp nào bị hủy.',
    'fixedAssetWarning.wayOut.ifTheirs.reject.draft':
      'Nếu có khoản như vậy, hãy làm tiếp các bước sau. Nếu bản nháp này đang chờ phê duyệt, nhờ từ chối yêu cầu đó.',
    'fixedAssetWarning.wayOut.ifTheirs.rejectLater.draft':
      'Nếu có khoản như vậy, hãy làm tiếp các bước sau. Nếu bản nháp này hoặc các bản nháp ghi ngày sau đang chờ phê duyệt, nhờ từ chối các yêu cầu đó.',
    'fixedAssetWarning.wayOut.checkLater':
      'Trước hết hãy kiểm tra các bút toán ghi ngày sau nêu trên: nếu có bút toán ghi thừa thì nhờ sửa, và bản nháp này có thể vẫn đúng.',
    'fixedAssetWarning.wayOut.ifNotRight.reject.approval':
      'Chỉ khi sau đó bản nháp này vẫn chưa đúng, hãy từ chối yêu cầu này và làm tiếp các bước sau. Từ chối không hủy bản nháp.',
    'fixedAssetWarning.wayOut.ifNotRight.reject.batch':
      'Chỉ khi sau đó bản nháp này vẫn chưa đúng, hãy từ chối lô này và làm tiếp các bước sau. Cả lô được trả lại, không bản nháp nào bị hủy.',
    'fixedAssetWarning.wayOut.ifNotRight.reject.draft':
      'Chỉ khi sau đó bản nháp này vẫn chưa đúng, hãy làm tiếp các bước sau. Nếu bản nháp đang chờ phê duyệt, nhờ từ chối yêu cầu đó.',
    'fixedAssetWarning.wayOut.ifNotRight.rejectLater.draft':
      'Chỉ khi sau đó bản nháp này vẫn chưa đúng, hãy làm tiếp các bước sau. Nếu bản nháp này hoặc các bản nháp ghi ngày sau đang chờ phê duyệt, nhờ từ chối các yêu cầu đó.',
    'fixedAssetWarning.wayOut.reject.approval':
      'Từ chối yêu cầu này. Từ chối không hủy bản nháp.',
    'fixedAssetWarning.wayOut.reject.batch':
      'Từ chối lô này. Cả lô được trả lại, không bản nháp nào bị hủy.',
    'fixedAssetWarning.wayOut.reject.draft':
      'Nếu bản nháp đang chờ phê duyệt, nhờ từ chối yêu cầu đó.',
    'fixedAssetWarning.wayOut.rejectLater.draft':
      'Nếu bản nháp này hoặc các bản nháp ghi ngày sau đang chờ phê duyệt, nhờ từ chối các yêu cầu đó.',
    'fixedAssetWarning.wayOut.discardAsk':
      'Nhờ hủy bản nháp: khi bản nháp còn mở thì không ghi được đối chiếu.',
    'fixedAssetWarning.wayOut.discardSelf':
      'Hủy bản nháp: khi bản nháp còn mở thì không ghi được đối chiếu.',
    'fixedAssetWarning.wayOut.discardLaterAsk':
      'Nhờ hủy bản nháp này và cả các bản nháp ghi ngày sau đó: khi bản nháp này còn mở thì không ghi được đối chiếu. Chỉ hủy bản nháp này là chưa đủ.',
    'fixedAssetWarning.wayOut.discardLaterSelf':
      'Hủy bản nháp này và cả các bản nháp ghi ngày sau đó: khi bản nháp này còn mở thì không ghi được đối chiếu. Chỉ hủy bản nháp này là chưa đủ.',
    'fixedAssetWarning.wayOut.match':
      'Đối chiếu các bút toán với tài sản trong Sổ tài sản cố định, hoặc nhờ kế toán hủy và ghi lại có gắn tài sản mà khoản khấu hao đó thuộc về trên cả hai dòng (chi phí khấu hao và hao mòn lũy kế; tách theo từng tài sản nếu thuộc nhiều tài sản).',
    'fixedAssetWarning.wayOut.matchPosted':
      'Đối chiếu các bút toán đã ghi sổ với tài sản trong Sổ tài sản cố định, hoặc nhờ kế toán hủy và ghi lại có gắn tài sản mà khoản khấu hao đó thuộc về trên cả hai dòng (chi phí khấu hao và hao mòn lũy kế; tách theo từng tài sản nếu thuộc nhiều tài sản).',
    'fixedAssetWarning.wayOut.batchDrafts':
      'Các bản nháp trong lô này không ghi tên tài sản thì không đối chiếu được khi còn là bản nháp: nhờ sửa từng bản nháp để ghi tên tài sản mà khoản khấu hao đó thuộc về trên cả hai dòng (chi phí khấu hao và hao mòn lũy kế; tách theo từng tài sản nếu thuộc nhiều tài sản), hoặc đưa bản nháp ra khỏi lô (ghi sổ riêng, rồi đối chiếu), trước khi yêu cầu duyệt lại lô.',
    'fixedAssetWarning.wayOut.again': 'Rồi lập lại khấu hao của tháng.',
    'fixedAssetWarning.wayOut.againInOrder':
      'Rồi lập lại khấu hao từng tháng theo thứ tự ngày, bắt đầu từ tháng này.',
    'fixedAssetWarning.laterEntry': '{name} ({date}, {amount})',
    'fixedAssetWarning.laterEntryMatch':
      '{name} ({date}, {amount}, đã đối chiếu)',
    'fixedAssetWarning.register': 'Mở Sổ tài sản cố định',
    'fixedAssetWarning.checked':
      'Ghi chú này được kiểm tra lần cuối lúc {time}. Mỗi lần bấm Phê duyệt, ghi chú được kiểm tra lại.',
    'fixedAssetWarning.checkedDraft':
      'Ghi chú này được kiểm tra lần cuối lúc {time}.',
    'fixedAssetWarning.unavailableTitle': 'Không kiểm tra được khấu hao',
    'fixedAssetWarning.unavailable':
      'Không kiểm tra được bản nháp này có ghi khấu hao lần thứ hai hay không. Điều đó không có nghĩa là không có gì cần xem: hãy xem Sổ tài sản cố định trước khi phê duyệt.',
    'fixedAssetWarning.changed.appeared':
      'Có cảnh báo khấu hao mới kể từ lần kiểm tra trước. Chưa gửi gì: hãy đọc cảnh báo, rồi bấm Phê duyệt lại.',
    'fixedAssetWarning.changed.changed':
      'Cảnh báo khấu hao đã thay đổi kể từ lần kiểm tra trước. Chưa gửi gì: hãy đọc cảnh báo, rồi bấm Phê duyệt lại.',
    'fixedAssetWarning.changed.gone':
      'Cảnh báo khấu hao không còn kể từ lần kiểm tra trước. Chưa gửi gì: bấm Phê duyệt lại để tiếp tục.',
    'fixedAssetWarning.changed.unavailable':
      'Không kiểm tra được cảnh báo khấu hao. Chưa gửi gì: hãy đọc ghi chú, rồi bấm Phê duyệt lại.',
    'fixedAssetWarning.batchIn':
      'Bản nháp trong lô có thể ghi khấu hao hai lần ({count}), mỗi bản có ghi chú bên dưới:',
    'fixedAssetWarning.batchUnavailable':
      'Bản nháp không kiểm tra được khấu hao ({count}), mỗi bản có ghi chú bên dưới:',
    'receiptDiscount.stock':
      "Chiết khấu của hóa đơn này là trên hàng nhận theo {receipt}. Hóa đơn tất toán số hàng đó theo giá của phiếu nhập và trừ chiết khấu vào giá trị hàng: {inStock} vào hàng còn tồn kho.",
    'receiptDiscount.sold':
      "Chiết khấu của hóa đơn này là trên hàng nhận theo {receipt}. Hóa đơn tất toán số hàng đó theo giá của phiếu nhập và trừ chiết khấu vào giá trị hàng: {sold} vào giá vốn của hàng đã bán.",
    'receiptDiscount.both':
      "Chiết khấu của hóa đơn này là trên hàng nhận theo {receipt}. Hóa đơn tất toán số hàng đó theo giá của phiếu nhập và trừ chiết khấu vào giá trị hàng: {inStock} vào hàng còn tồn kho và {sold} vào giá vốn của hàng đã bán.",
    'receiptDiscount.stockPosted':
      "Chiết khấu của hóa đơn này là trên hàng nhận theo {receipt}. Hóa đơn đã tất toán số hàng đó theo giá của phiếu nhập và đã trừ chiết khấu vào giá trị hàng: {inStock} vào hàng còn tồn kho.",
    'receiptDiscount.soldPosted':
      "Chiết khấu của hóa đơn này là trên hàng nhận theo {receipt}. Hóa đơn đã tất toán số hàng đó theo giá của phiếu nhập và đã trừ chiết khấu vào giá trị hàng: {sold} vào giá vốn của hàng đã bán.",
    'receiptDiscount.bothPosted':
      "Chiết khấu của hóa đơn này là trên hàng nhận theo {receipt}. Hóa đơn đã tất toán số hàng đó theo giá của phiếu nhập và đã trừ chiết khấu vào giá trị hàng: {inStock} vào hàng còn tồn kho và {sold} vào giá vốn của hàng đã bán.",
    'receiptDiscount.row':
      "{item} tại {location}: còn tồn {left} trên {units}",
    'receiptDiscount.why':
      "Theo chế độ kế toán Việt Nam, chiết khấu khi mua hàng được trừ vào giá gốc của hàng.",
    'receiptDiscount.corrects':
      "Bút toán này điều chỉnh {invoice}. Hóa đơn đó được ghi sổ trước khi Pacioli trừ chiết khấu trước thuế vào giá trị hàng, nên chiết khấu trên hàng nhận theo {receipt} vẫn nằm ở hàng đã nhận chưa có hóa đơn. Bút toán này tất toán số đó và trừ vào hàng còn tồn kho và giá vốn của hàng đã bán:",
    'receiptDiscount.correctsPosted':
      "Bút toán này đã điều chỉnh {invoice}. Hóa đơn đó được ghi sổ trước khi Pacioli trừ chiết khấu trước thuế vào giá trị hàng, nên chiết khấu trên hàng nhận theo {receipt} vẫn nằm ở hàng đã nhận chưa có hóa đơn. Bút toán này đã tất toán số đó và đã trừ vào hàng còn tồn kho và giá vốn của hàng đã bán:",
    'receiptDiscount.correctionRow':
      "{item} tại {location}: trừ {inStock} vào {left} trên {units} đơn vị còn tồn kho, trừ {sold} vào giá vốn hàng bán",
    'receiptDiscount.note':
      "Chứng từ trả lại hàng mua này nhận lại {rated} đơn vị hàng nhận theo {receipt} theo giá của phiếu nhập: số hàng đó chưa được trả lại nhà cung cấp theo giá đã trừ chiết khấu. Vì vậy chứng từ tất toán hàng đã nhận chưa có hóa đơn theo giá đầy đủ, và chiết khấu của chúng được cộng lại vào giá trị hàng: {where}.",
    'receiptDiscount.notePosted':
      "Chứng từ trả lại hàng mua này đã nhận lại {rated} đơn vị hàng nhận theo {receipt} theo giá của phiếu nhập: số hàng đó chưa được trả lại nhà cung cấp theo giá đã trừ chiết khấu. Vì vậy chứng từ đã tất toán hàng đã nhận chưa có hóa đơn theo giá đầy đủ, và chiết khấu của chúng đã được cộng lại vào giá trị hàng: {where}.",
    'receiptDiscount.noteFor':
      'Chứng từ trả lại hàng mua này dành cho hàng nhận theo {receipt}.',
    'receiptDiscount.noteForPosted':
      'Chứng từ trả lại hàng mua này đã ghi cho hàng nhận theo {receipt}.',
    'receiptDiscount.noteStays':
      '{noted} đơn vị vẫn còn trong kho. Số hàng này giữ nguyên giá trị trong kho cho đến khi được trả lại nhà cung cấp, và trong thời gian đó, tài khoản hàng đã nhận chưa có hóa đơn (3389) giữ khoản giá trị này.',
    'receiptDiscount.noteStaysPosted':
      '{noted} đơn vị vẫn còn trong kho khi chứng từ được ghi sổ. Số hàng này giữ nguyên giá trị trong kho cho đến khi được trả lại nhà cung cấp, và trong thời gian đó, tài khoản hàng đã nhận chưa có hóa đơn (3389) giữ khoản giá trị này.',
    'receiptDiscount.noteAtNet':
      "{atNet} đơn vị đã được trả lại nhà cung cấp theo giá đã trừ chiết khấu, nên được nhận lại theo giá đó.",
    'receiptDiscount.whereStock':
      "{inStock} vào hàng còn tồn kho",
    'receiptDiscount.whereSold':
      "{sold} vào giá vốn hàng đã bán",
    'receiptDiscount.whereBoth':
      "{inStock} vào hàng còn tồn kho và {sold} vào giá vốn hàng đã bán",
    'receiptDiscount.return':
      "Phiếu trả hàng này trả lại hàng nhận theo {receipt}, mà hóa đơn của nó đã trừ chiết khấu vào giá trị hàng. Hàng chưa có hóa đơn được trả trước, theo giá của phiếu nhập; sau đó đến hàng đã có hóa đơn, theo giá đã trừ chiết khấu:",
    'receiptDiscount.returnPosted':
      "Phiếu trả hàng này đã trả lại hàng nhận theo {receipt}, mà hóa đơn của nó đã trừ chiết khấu vào giá trị hàng. Hàng chưa có hóa đơn được trả trước, theo giá của phiếu nhập; sau đó đến hàng đã có hóa đơn, theo giá đã trừ chiết khấu:",
    'receiptDiscount.returnRow':
      "{item}: {unbilled} chưa có hóa đơn theo giá {rate}, {billed} đã có hóa đơn theo giá {net}",
    'receiptDiscount.back':
      "{back} của khoản chiết khấu là trên hàng đã trả lại nhà cung cấp: khoản này nằm lại ở hàng đã nhận chưa có hóa đơn cho đến khi chứng từ trả lại hàng mua nhận lại số hàng đó.",
    'receiptDiscount.preview':
      "Bản xem trước: cách áp dụng quy định Việt Nam cho trường hợp này vẫn đang được xác nhận (VN-Q12).",
    'receiptDiscount.vatBill':
      'Thuế GTGT của hóa đơn này, sau khi trừ chiết khấu nếu có, được tính vào giá gốc của hàng nhận theo {receipt}. Giá gốc thay đổi: {where}.',
    'receiptDiscount.vatBillPosted':
      'Thuế GTGT của hóa đơn này, sau khi trừ chiết khấu nếu có, được tính vào giá gốc của hàng nhận theo {receipt}. Giá gốc đã thay đổi: {where}.',
    'receiptDiscount.vatNote':
      'Chứng từ trả lại hàng mua này nhận lại {rated} đơn vị hàng nhận theo {receipt}, cùng với thuế GTGT mà hóa đơn mua đã tính vào giá gốc. Giá gốc thay đổi: {where}.',
    'receiptDiscount.vatNotePosted':
      'Chứng từ trả lại hàng mua này đã nhận lại {rated} đơn vị hàng nhận theo {receipt}, cùng với thuế GTGT mà hóa đơn mua đã tính vào giá gốc. Giá gốc đã thay đổi: {where}.',
    'receiptDiscount.vatNoteAtNet':
      '{atNet} đơn vị đã được trả lại nhà cung cấp theo giá đã gồm khoản thuế đó, nên được nhận lại theo giá đó.',
    'receiptDiscount.vatInStock':
      '{amount} ở hàng còn tồn kho',
    'receiptDiscount.vatSold':
      '{amount} ở giá vốn hàng bán',
    'receiptDiscount.vatIssued':
      '{amount} ở {account}',
    'receiptDiscount.vatMade':
      '{amount} ở hàng tồn kho được sản xuất từ số hàng đó',
    'receiptDiscount.follows':
      "Chiết khấu của hóa đơn này là trên hàng nhận theo {receipt}. Hóa đơn tất toán số hàng đó theo giá của phiếu nhập và trừ chiết khấu vào giá trị hàng, theo nơi hàng đang ở: {where}.",
    'receiptDiscount.followsPosted':
      "Chiết khấu của hóa đơn này là trên hàng nhận theo {receipt}. Hóa đơn đã tất toán số hàng đó theo giá của phiếu nhập và đã trừ chiết khấu vào giá trị hàng, theo nơi hàng ở lúc đó: {where}.",
    'receiptDiscount.where':
      "Chiết khấu được trừ vào: {where}.",
    'receiptDiscount.notExpense':
      "{account} không phải là tài khoản chi phí. Nếu khoản này đang được phân bổ theo tháng, hoặc là một phần của tài sản, thì lịch phân bổ hoặc nguyên giá tài sản không tự thay đổi: hãy hỏi kế toán.",
    'receiptDiscount.vatBack':
      '{back} là của hàng đã trả lại nhà cung cấp: khoản này nằm lại ở hàng đã nhận chưa có hóa đơn cho đến khi chứng từ trả lại hàng mua nhận lại số hàng đó.',
    'receiptDiscount.vatBillNone':
      'Thuế GTGT của hóa đơn này, sau khi trừ chiết khấu nếu có, được tính vào giá gốc của hàng nhận theo {receipt}. Giá gốc của hàng không thay đổi.',
    'receiptDiscount.vatBillNonePosted':
      'Thuế GTGT của hóa đơn này, sau khi trừ chiết khấu nếu có, được tính vào giá gốc của hàng nhận theo {receipt}. Giá gốc của hàng không thay đổi.',
    'receiptDiscount.none':
      'Chiết khấu của hóa đơn này là trên hàng nhận theo {receipt}. Giá gốc của hàng không thay đổi.',
    'receiptDiscount.nonePosted':
      'Chiết khấu của hóa đơn này là trên hàng nhận theo {receipt}. Giá gốc của hàng không thay đổi.',
    'receiptDiscount.vatCleared':
      '{cleared} đã nằm trong giá gốc của số hàng này từ trước: chứng từ trả lại hàng mua đã giữ nguyên khoản đó. Với phần này, hóa đơn chỉ tất toán hàng đã nhận chưa có hóa đơn (3389).',
    'receiptDiscount.cleared':
      '{cleared} của khoản chiết khấu đã được trừ vào giá gốc của số hàng này từ trước: chứng từ trả lại hàng mua đã giữ nguyên khoản đó. Với phần này, hóa đơn chỉ tất toán hàng đã nhận chưa có hóa đơn (3389).',
    'receiptDiscount.vatCarried':
      'Trong đó {amount} được ghi vào giá vốn của hàng đã bán hoặc đã dùng: đây là thuế GTGT của số hàng giữ lại, trước đó nằm ở số hàng trả lại.',
    'receiptDiscount.vatCarriedPosted':
      'Trong đó {amount} đã được ghi vào giá vốn của hàng đã bán hoặc đã dùng: đây là thuế GTGT của số hàng giữ lại, trước đó nằm ở số hàng trả lại.',
    'receiptDiscount.carried':
      'Phiếu này giảm {amount} giá vốn của hàng đã bán hoặc đã dùng: đây là chiết khấu của số hàng giữ lại, trước đó nằm ở số hàng trả lại.',
    'receiptDiscount.carriedPosted':
      'Phiếu này đã giảm {amount} giá vốn của hàng đã bán hoặc đã dùng: đây là chiết khấu của số hàng giữ lại, trước đó nằm ở số hàng trả lại.',
    'receiptDiscount.vatReturn':
      'Phiếu trả hàng này trả lại hàng nhận theo {receipt}, mà hóa đơn của nó đã tính thuế GTGT vào giá gốc. Hàng chưa có hóa đơn được trả trước, theo giá của phiếu nhập; sau đó đến hàng đã có hóa đơn, theo giá đã gồm thuế:',
    'receiptDiscount.vatReturnPosted':
      'Phiếu trả hàng này đã trả lại hàng nhận theo {receipt}, mà hóa đơn của nó đã tính thuế GTGT vào giá gốc. Hàng chưa có hóa đơn được trả trước, theo giá của phiếu nhập; sau đó đến hàng đã có hóa đơn, theo giá đã gồm thuế:',
    'stock.col.balanceQuantity': 'Số lượng sau',
    'stock.col.balanceValue': 'Giá trị sau',
    'stock.col.document': 'Chứng từ',
    'stock.col.refPrice': 'Giá tham khảo',
    'stock.total': 'Tổng cộng',
    'stock.asAtMethod': 'Tại ngày {date}; tính giá theo {method}.',
    'stock.toTie': 'Đối chiếu với sổ cái',
    'stock.toBalance': 'Tồn kho',
    'stock.fromDate': 'Từ ngày',
    'stock.toDate': 'Đến ngày',
    'stock.entries': 'Bút toán kho',
    'keepsCost.title':
      'Các chứng từ sau đó giữ nguyên giá vốn',
    'keepsCost.cameIn':
      'Nếu hủy {doc}, các chứng từ sau vẫn giữ giá vốn đã tính cả chứng từ này:',
    'keepsCost.wentOut':
      'Nếu không có {doc}, giá vốn của các chứng từ sau đã khác. Chúng giữ nguyên giá vốn hiện có:',
    'keepsCost.row':
      '{doc}: {cost}.',
    'keepsCost.why.INVOICED':
      'Giữ nguyên vì đã lập hóa đơn ({invoices}).',
    'keepsCost.why.TILL_SALE':
      'Giữ nguyên vì là đơn bán tại quầy.',
    'keepsCost.why.RETURNED':
      'Giữ nguyên vì đã có hàng bị trả lại.',
    'keepsCost.why.CLOSED':
      'Giữ nguyên vì sổ sách đã khóa đến hết ngày {date}.',
    'keepsCost.why.USED_BY':
      'Giữ nguyên vì hàng đã chuyển tiếp vào {by}, là chứng từ được giữ nguyên.',
    'keepsCost.why.CAME_THROUGH':
      'Giữ nguyên vì hàng đã đi qua {by}, là chứng từ được giữ nguyên.',
    'keepsCost.why.BILL_STANDS':
      'Giữ nguyên vì {by}, là chứng từ được giữ nguyên, đã ghi thuế GTGT, chiết khấu hoặc phần sửa thuế GTGT của hóa đơn đã hủy theo nơi chứng từ này đưa hàng đến.',
    'keepsCost.why.GOODS_WENT_OUT':
      'Không phải làm lại gì cho chứng từ này.',
    'keepsCost.showAll':
      'Hiện tất cả ({count})',
    'keepsCost.more':
      'Có tất cả {total} chứng từ; {count} chứng từ không liệt kê ở đây.',
    'keepsCost.evensOut':
      'Nếu giá vốn bị sai, giá trị hàng còn tồn cũng sai đúng số tiền đó theo chiều ngược lại, và các lần bán sau sẽ tự bù lại.',
    'keepsCost.noneLeft':
      'Nếu không còn hàng tồn, số tiền đó nằm lại trên tài khoản hàng tồn kho cho đến khi nhập thêm hàng. Hãy hỏi kế toán của bạn trước khi hết năm.',
    'keepsCost.noJournal':
      'Đừng sửa bằng bút toán: tài khoản hàng tồn kho sẽ không còn khớp với hàng trong kho.',
    'keepsCost.yearEnd':
      'Nếu cuối năm vẫn còn hàng tồn, hãy hỏi kế toán của bạn xem có nên xuất hết hàng rồi nhập lại theo đúng giá không.',
    'partOfInvoice.title': 'Một hóa đơn cho nhiều lần giao hàng',
    'partOfInvoice.is':
      'Hóa đơn GTGT ký hiệu {series}, số {number} được nhập thành nhiều phần, mỗi lần giao hàng một phần: {parts}.',
    'partOfInvoice.together': 'Tổng cộng là {amount}, đã gồm thuế GTGT.',
    'partOfInvoice.compare':
      'Hãy đối chiếu với hóa đơn của nhà cung cấp trước khi duyệt. Nếu ít hơn, có thể còn thiếu một lần giao hàng; nếu nhiều hơn, đừng duyệt.',
    'notByBank.title':
      'Các khoản mua từ 5 triệu đồng trở lên (gồm thuế GTGT) không trả qua ngân hàng',
    'notByBank.unchanged':
      'Số liệu trên tờ khai không thay đổi. Hãy đưa danh sách này cho kế toán trước khi dùng tờ khai.',
    'notByBank.off.vat':
      'Thuế GTGT có thể không được khấu trừ: {amount}',
    'notByBank.off.cost':
      'Trả bằng tiền mặt trong năm {year}, có thể không được trừ: {amount}',
    'notByBank.off.costBefore':
      'Trả bằng tiền mặt trong năm {year}: {amount}. Nếu hàng hóa, tài sản hoặc chi phí trả trước này đến năm {next} mới thành chi phí, phần đó cũng thuộc về đây; với tài sản, là mọi năm có trích khấu hao.',
    'notByBank.back':
      'Thuế GTGT được khấu trừ lại: {amount}',
    'notByBank.toCheck':
      'Cần kiểm tra, không cộng vào',
    'notByBank.toCheckYear':
      'Cần kiểm tra cho năm {year}, không cộng vào',
    'notByBank.undated':
      'Chưa trả và không có hạn thanh toán, nên Pacioli không biết thuộc kỳ nào: {count}',
    'notByBank.row':
      '{bill} ngày {day}, {party}: {why}.',
    'notByBank.rowNumbered':
      '{bill} (hóa đơn {number}) ngày {day}, {party}: {why}.',
    'notByBank.itsVat':
      'Thuế GTGT {amount}',
    'notByBank.itsCost':
      'Chi phí {amount}',
    'notByBank.method':
      '(phương thức trên phiếu trả là {method})',
    'notByBank.showAll':
      'Hiện {count} khoản còn lại',
    'notByBank.lostVat':
      'Thuế GTGT không được khấu trừ vì trả tiền mặt cũng không được tính vào chi phí được trừ.',
    'notByBank.limits':
      'Đây là số liệu trên sổ sách hôm nay. Pacioli xem tiền đi ra từ tài khoản nào. Pacioli không thấy được việc nộp tiền mặt vào tài khoản của nhà cung cấp (vẫn bị coi là trả tiền mặt), hoặc hạn thanh toán trong hợp đồng khác với trên hóa đơn, trừ khi đã có người nhập hạn đó ở trang tờ khai thuế GTGT của Pacioli. Một số khoản mua bằng tiền mặt của người dân ở vùng khó khăn vẫn được chấp nhận khi tính thuế thu nhập. Khoản mua chỉ ghi bằng bút toán không có trong danh sách.',
    'notByBank.limitsHousehold':
      'Đây là số liệu trên sổ sách hôm nay. Pacioli xem tiền đi ra từ tài khoản nào. Pacioli không thấy được việc nộp tiền mặt vào tài khoản của nhà cung cấp (vẫn bị coi là trả tiền mặt). Khoản mua chỉ ghi bằng bút toán không có trong danh sách.',
    'notByBank.unread':
      'Pacioli chỉ nêu các khoản mua không trả qua ngân hàng khi sổ sách ghi bằng đồng, nên các khoản này chưa được kiểm tra.',
    'notByBank.reason.paidInCash':
      'trả bằng tiền mặt ngày {on}',
    'notByBank.reason.pastDue':
      'đến hạn ngày {due} và chưa trả qua ngân hàng',
    'notByBank.reason.paidByBankLater':
      'trả qua ngân hàng ngày {on}, sau hạn thanh toán',
    'notByBank.reason.noDueDate':
      'không có hạn thanh toán, nên không biết thuộc kỳ nào',
    'notByBank.reason.otherAccount':
      'thanh toán ngày {on} qua {account}, tài khoản không cho biết là tiền mặt hay ngân hàng',
    'notByBank.reason.otherAccountWithCash':
      'thanh toán ngày {on} bằng một bút toán có một phần tiền mặt ({account}), nên Pacioli không biết trả thế nào. Muốn trả lời, phải tách bút toán',
    'notByBank.reason.writtenOff':
      'được xóa nợ một phần ngày {on}',
    'notByBank.reason.paymentNamesNoBill':
      'đến hạn ngày {due}; có một khoản trả cho nhà cung cấp này không ghi hóa đơn nào và có thể là cho hóa đơn này',
    'notByBank.reason.paymentNamesNoBillUndated':
      'không có hạn thanh toán; có một khoản trả cho nhà cung cấp này không ghi hóa đơn nào và có thể là cho hóa đơn này',
    'notByBank.reason.debitNote':
      'dưới 5 triệu chỉ vì có phiếu giảm trừ',
    'notByBank.reason.olderRule':
      'có trước quy định 5 triệu, nên có thể áp dụng mức cũ',
    'notByBank.reason.householdRule':
      'trước ngày quy định có hiệu lực (05/03/2026), và nghị định không nói rõ có áp dụng cho cả năm hay không',
    'notByBank.namesNoBill': 'Tiền mặt, hoặc khoản có thể là tiền mặt, trả nhà cung cấp mà không ghi hóa đơn nào: {count}. Có thể là trả cho một khoản mua từ 5 triệu đồng trở lên mà sổ sách chưa ghi là đã trả.',
    'notByBank.namesNoBillRow': '{party}: {amount} bằng tiền mặt, lần cuối ngày {on} ({documents}).',
    'notByBank.namesNoBillUnclear': '{party}: {amount}, lần cuối ngày {on}, ít nhất một phần từ tài khoản không cho biết là tiền mặt hay ngân hàng ({documents}).',
    'purchaseAnswer.openPaid': 'Cho biết đã trả thế nào',
    'purchaseAnswer.openPaidLabel': 'Cho biết {bill} đã được trả thế nào',
    'purchaseAnswer.openDue': 'Nhập hạn thanh toán theo hợp đồng',
    'purchaseAnswer.openDueLabel': 'Nhập hạn thanh toán theo hợp đồng của {bill}',
    'purchaseAnswer.askPaid': '{document} đã trả {bill} như thế nào?',
    'purchaseAnswer.askDue': 'Theo hợp đồng, {bill} đến hạn thanh toán khi nào?',
    'purchaseAnswer.noneFits': 'Nếu không có cách nào đúng, ví dụ bạn trả từ tài khoản cá nhân, đừng trả lời: hóa đơn vẫn nằm trong phần cần kiểm tra.',
    'purchaseAnswer.how.bank': 'Chuyển khoản hoặc thẻ, từ tài khoản của mình',
    'purchaseAnswer.how.cash': 'Tiền mặt, kể cả khi nộp tiền mặt vào tài khoản của họ',
    'purchaseAnswer.how.setOffGoods': 'Bù trừ với hàng hóa, dịch vụ mình bán cho họ',
    'purchaseAnswer.how.setOffDebt': 'Bù trừ với khoản vay hoặc khoản khác họ nợ mình',
    'purchaseAnswer.how.thirdParty': 'Bên thứ ba trả thay, hoặc trả cho bên thứ ba',
    'purchaseAnswer.how.employee': 'Nhân viên trả trước, công ty hoàn lại cho nhân viên',
    'purchaseAnswer.needs.setOffGoods': 'Được coi là thanh toán không dùng tiền mặt nếu hợp đồng có quy định và hai bên đã ký biên bản đối chiếu. Nếu bù trừ qua bên thứ ba, phải có biên bản do cả ba bên ký.',
    'purchaseAnswer.needs.setOffDebt': 'Được coi là thanh toán không dùng tiền mặt nếu hợp đồng có quy định. Với khoản vay, hợp đồng vay bằng văn bản phải được lập trước đó và tiền được chuyển từ tài khoản bên cho vay sang tài khoản bên vay.',
    'purchaseAnswer.needs.thirdParty': 'Được coi là thanh toán không dùng tiền mặt nếu hợp đồng bằng văn bản có quy định, bên thứ ba hoạt động hợp pháp và chính khoản trả đó không dùng tiền mặt.',
    'purchaseAnswer.needs.employee': 'Được coi là thanh toán không dùng tiền mặt nếu quy chế của công ty cho phép, nhân viên đã trả không dùng tiền mặt và công ty hoàn lại cho nhân viên cũng không dùng tiền mặt.',
    'purchaseAnswer.needsAll': 'Nếu thiếu một điểm, đừng trả lời: hóa đơn vẫn nằm trong phần cần kiểm tra.',
    'purchaseAnswer.when.date': 'Vào ngày này',
    'purchaseAnswer.when.after': 'Sau ngày hóa đơn một số ngày, áp dụng cả cho các hóa đơn khác chưa có hạn thanh toán của nhà cung cấp này',
    'purchaseAnswer.when.none': 'Không thỏa thuận hạn thanh toán',
    'purchaseAnswer.noneNote': 'Hóa đơn vẫn nằm trong phần cần kiểm tra: hãy hỏi kế toán có phải giảm thuế GTGT của hóa đơn này không, và ở tờ khai kỳ nào.',
    'purchaseAnswer.dueDate': 'Hạn thanh toán theo hợp đồng',
    'purchaseAnswer.day.setOffGoods': 'Ngày ký biên bản đối chiếu hoặc biên bản bù trừ',
    'purchaseAnswer.day.setOffDebt': 'Ngày ký văn bản bù trừ',
    'purchaseAnswer.day.thirdParty': 'Ngày trên chứng từ ngân hàng',
    'purchaseAnswer.day.employee': 'Ngày hoàn lại tiền cho nhân viên',
    'purchaseAnswer.days': 'Số ngày sau ngày hóa đơn',
    'purchaseAnswer.forBills': 'Số hóa đơn của {party} được áp dụng: {count}',
    'purchaseAnswer.most': 'Mỗi lần nhiều nhất {most} hóa đơn: {most} hóa đơn đầu đã được chọn. Hãy trả lời cho các hóa đơn còn lại sau.',
    'purchaseAnswer.bill': '{bill} ngày {day}, {amount}',
    'purchaseAnswer.billDue': '{bill} ngày {day}, {amount}: đến hạn ngày {due}',
    'purchaseAnswer.inWriting': 'Hạn này có trong hợp đồng hoặc phụ lục bằng văn bản, ký trước khi hóa đơn đến hạn. Nếu phụ lục đổi hạn thanh toán, phụ lục được ký trước hạn cũ.',
    'purchaseAnswer.papers': 'Hợp đồng hoặc giấy tờ nào chứng minh',
    'purchaseAnswer.changesNothing': 'Câu trả lời được lưu cùng tên của bạn. Nó chuyển hóa đơn sang phần khác trong các danh sách này, không thay đổi số liệu trên tờ khai và không ghi sổ.',
    'purchaseAnswer.save': 'Lưu câu trả lời',
    'purchaseAnswer.cancel': 'Hủy',
    'purchaseAnswer.saved': 'Đã lưu câu trả lời cho {bills}.',
    'purchaseAnswer.undone': 'Đã rút lại câu trả lời cho {bill}. Các danh sách không còn dựa vào câu trả lời đó.',
    'purchaseAnswer.notSaved': 'Chưa lưu được. {why}',
    'purchaseAnswer.wrong.choose': 'Hãy chọn một câu trả lời.',
    'purchaseAnswer.wrong.day': 'Hãy nhập ngày.',
    'purchaseAnswer.wrong.dayRange': 'Ngày không được sau hôm nay.',
    'purchaseAnswer.wrong.dueRange': 'Hạn thanh toán không được trước ngày hóa đơn.',
    'purchaseAnswer.wrong.days': 'Hãy nhập số ngày, tối đa 3650.',
    'purchaseAnswer.wrong.bills': 'Hãy chọn ít nhất một hóa đơn.',
    'purchaseAnswer.wrong.writing': 'Chỉ tính hạn có trong hợp đồng hoặc phụ lục bằng văn bản, ký trước khi hóa đơn đến hạn. Phụ lục ký sau hạn cũ không được tính. Nếu không có giấy tờ phù hợp, hóa đơn vẫn nằm trong phần cần kiểm tra.',
    'purchaseAnswer.wrong.most': 'Chọn nhiều nhất {most} hóa đơn.',
    'purchaseAnswer.wrong.papers': 'Hãy cho biết hợp đồng hoặc giấy tờ nào chứng minh.',
    'purchaseAnswer.answered': 'Hóa đơn tính theo câu trả lời: {count}',
    'purchaseAnswer.answeredRow': '{bill} ngày {day}, {party}: {said} {by}',
    'purchaseAnswer.said.agreed': 'đến hạn ngày {due} theo hợp đồng.',
    'purchaseAnswer.said.noneAgreed': 'không thỏa thuận hạn thanh toán.',
    'purchaseAnswer.said.bank': '{document} trả {amount} qua ngân hàng.',
    'purchaseAnswer.said.cash': '{document} trả {amount} bằng tiền mặt.',
    'purchaseAnswer.said.setOffGoods': '{amount} bù trừ với hàng hóa, dịch vụ ngày {on}, {document}.',
    'purchaseAnswer.said.setOffDebt': '{amount} bù trừ với khoản vay hoặc khoản nợ ngày {on}, {document}.',
    'purchaseAnswer.said.thirdParty': '{amount} trả thông qua bên thứ ba ngày {on}, {document}.',
    'purchaseAnswer.said.employee': '{amount} do nhân viên trả trước, hoàn lại ngày {on}, {document}.',
    'purchaseAnswer.said.restInCash': '{document} trả {amount} bằng tiền mặt ngày {on}, không có trong các danh sách này. Khoản này được phép trả bằng tiền mặt: sau khi bù trừ hoặc trả thông qua bên thứ ba cho {bills}, phần còn lại phải trả dưới 5 triệu đồng.',
    'purchaseAnswer.byPerson': '{by} đã trả lời.',
    'purchaseAnswer.byDelegate': 'Delegate {by} đã trả lời.',
    'purchaseAnswer.withPapers': 'Giấy tờ: {papers}',
    'purchaseAnswer.undo': 'Rút lại',
    'purchaseAnswer.undoLabel': 'Rút lại câu trả lời cho {bill}',
    'notByBank.show': 'Hiện các hóa đơn',
    'notByBank.hide': 'Ẩn các hóa đơn',
    'notByBank.count.paidInCash': 'Hóa đơn trả bằng tiền mặt: {count}',
    'notByBank.count.pastDue': 'Quá hạn và chưa trả qua ngân hàng: {count}',
    'notByBank.count.paidByBankLater': 'Trả qua ngân hàng sau hạn: {count}',
    'notByBank.count.noDueDate': 'Không có hạn thanh toán: {count}',
    'notByBank.count.otherAccount': 'Thanh toán qua tài khoản khác: {count}',
    'notByBank.count.writtenOff': 'Được xóa nợ một phần: {count}',
    'notByBank.count.paymentNamesNoBill': 'Có khoản trả không ghi hóa đơn: {count}',
    'notByBank.count.debitNote': 'Dưới 5 triệu chỉ vì có phiếu giảm trừ: {count}',
    'notByBank.count.olderRule': 'Có thể áp dụng mức cũ: {count}',
    'notByBank.count.householdRule': 'Trước ngày 05/03/2026: {count}',
    'home.payByBank.title.other': '{count} hóa đơn cần chuyển khoản',
    'home.payByBank.unit': 'hạn chuyển khoản gần nhất',
    'home.payByBank.late': 'Quá hạn: {count}.',
    'home.payByBank.soon': 'Sắp đến hạn: {count}.',
    'home.payByBank.vat': 'Thuế GTGT có thể bị giảm: {amount} đồng.',
    'home.payByBank.drafted': 'Đã nhập chứng từ chuyển khoản cho: {count}.',
    'home.payByBank.action': 'Xem các hóa đơn',
    'home.unchecked.payByBank': 'hóa đơn cần chuyển khoản',
    'notByBank.inTime': 'Còn kịp chuyển khoản: {count}. Thuế GTGT có thể bị giảm: {amount}',
    'notByBank.lateNote': 'Quá hạn: nếu bạn chuyển khoản các hóa đơn này chậm nhất ngày {last}, tờ khai kỳ này không bị giảm thuế GTGT được khấu trừ của các hóa đơn này. Nếu chuyển khoản sau ngày đó, số thuế này bị giảm ở tờ khai kỳ này và được khấu trừ lại ở kỳ bạn chuyển khoản. Phần trả bằng tiền mặt không được khấu trừ.',
    'notByBank.maybePaid': 'Có một khoản trả cho nhà cung cấp này không ghi hóa đơn nào và có thể là cho hóa đơn này: hãy kiểm tra trước khi trả.',
    'notByBank.maybePaidTitle': 'Có thể đã trả, hãy kiểm tra trước khi trả. Không cộng vào: {count}',
    'notByBank.laterReturn': 'Hóa đơn này đến hạn sau kỳ của tờ khai này. Nếu không chuyển khoản kịp, thuế GTGT của hóa đơn bị giảm ở một tờ khai sau.',
    'notByBank.draft.bank': 'Bản nháp {document} trả hóa đơn này qua ngân hàng.',
    'notByBank.draft.cash': 'Bản nháp {document} trả hóa đơn này bằng tiền mặt. Thuế GTGT của phần trả bằng tiền mặt không được khấu trừ.',
    'notByBank.draft.unknown': 'Bản nháp {document} trả hóa đơn này từ tài khoản không cho biết là tiền mặt hay ngân hàng.',
    'notByBank.draftPart.bank': 'Bản nháp {document} chỉ trả {amount} của hóa đơn này qua ngân hàng.',
    'notByBank.draftPart.cash': 'Bản nháp {document} trả {amount} của hóa đơn này bằng tiền mặt. Thuế GTGT của phần trả bằng tiền mặt không được khấu trừ.',
    'notByBank.draftPart.unknown': 'Bản nháp {document} trả {amount} của hóa đơn này từ tài khoản không cho biết là tiền mặt hay ngân hàng.',
    'notByBank.posted.bank': '{document} đã ghi sổ, đề ngày {date}, trả {amount} qua ngân hàng.',
    'notByBank.posted.cash': '{document} đã ghi sổ, đề ngày {date}, trả {amount} bằng tiền mặt. Thuế GTGT của phần trả bằng tiền mặt không được khấu trừ.',
    'notByBank.posted.unknown': '{document} đã ghi sổ, đề ngày {date}, trả {amount} từ tài khoản không cho biết là tiền mặt hay ngân hàng.',
    'notByBank.paysLate': 'Chứng từ này đề ngày {date}, trong khi hóa đơn cần được chuyển khoản chậm nhất vào ngày {by}.',
    'notByBank.reason.dueSoon': 'đến hạn ngày {due}; hãy chuyển khoản chậm nhất vào ngày đó',
    'notByBank.reason.offTwicePastDue': 'trả lại hàng ngày {on}. Trong số thuế GTGT mà tờ khai này giảm cho số hàng đó, {amount} có thể đã bị giảm vì quá hạn thanh toán. Hãy hỏi kế toán trước khi nộp tờ khai để không bị giảm hai lần',
    'notByBank.reason.offTwiceCash': 'trả lại hàng ngày {on}. Trong số thuế GTGT mà tờ khai này giảm cho số hàng đó, {amount} có thể đã bị giảm vì trả bằng tiền mặt. Hãy hỏi kế toán trước khi nộp tờ khai để không bị giảm hai lần',
    'notByBank.count.dueSoon': 'Sắp đến hạn: {count}',
    'notByBank.count.offTwicePastDue': 'Trả lại hàng sau khi đã giảm thuế vì quá hạn: {count}',
    'notByBank.count.offTwiceCash': 'Trả lại hàng sau khi đã giảm thuế vì trả tiền mặt: {count}',
    'cashCost.title':
      'Trả bằng tiền mặt có thể làm bạn mất quyền lợi về thuế',
    'cashCost.both':
      'Thuế GTGT {vat} có thể không được khấu trừ, và {cost} có thể không được tính vào chi phí được trừ khi tính thuế thu nhập: hóa đơn của một nhà cung cấp trong một ngày cộng lại từ 5 triệu đồng trở lên.',
    'cashCost.vat':
      'Thuế GTGT {vat} có thể không được khấu trừ: hóa đơn của một nhà cung cấp trong một ngày cộng lại từ 5 triệu đồng trở lên.',
    'cashCost.cost':
      '{cost} có thể không được tính vào chi phí được trừ khi tính thuế thu nhập: hóa đơn của một nhà cung cấp trong một ngày cộng lại từ 5 triệu đồng trở lên.',
    'cashCost.check':
      'Hãy hỏi kế toán về các hóa đơn dưới đây: có thể áp dụng mức cũ, hoặc chỉ nhờ phiếu giảm trừ mà tổng xuống dưới 5 triệu.',
    'cashCost.checkHousehold':
      'Hãy hỏi kế toán về các hóa đơn dưới đây: có trước ngày quy định có hiệu lực (05/03/2026), và nghị định không nói rõ có áp dụng cho cả năm hay không, hoặc chỉ nhờ phiếu giảm trừ mà tổng xuống dưới 5 triệu.',
    'cashCost.transfer':
      'Nếu khoản này chưa trả, hãy chuyển khoản từ tài khoản ngân hàng của doanh nghiệp sang tài khoản của nhà cung cấp để vẫn được khấu trừ thuế và tính vào chi phí được trừ. Nộp tiền mặt vào tài khoản của nhà cung cấp vẫn bị coi là trả tiền mặt.',
    'cashCost.transferHousehold':
      'Nếu khoản này chưa trả, hãy chuyển khoản từ tài khoản ngân hàng của hộ kinh doanh sang tài khoản của nhà cung cấp để vẫn được tính vào chi phí được trừ. Nộp tiền mặt vào tài khoản của nhà cung cấp vẫn bị coi là trả tiền mặt.',
    'cashCost.part':
      'Chỉ phần trả bằng chuyển khoản mới được khấu trừ. Phần đã trả tiền mặt không được khấu trừ lại.',
    'cashCost.partHousehold':
      'Chỉ phần trả bằng chuyển khoản mới được tính vào chi phí được trừ. Phần đã trả tiền mặt không được tính lại.',
    'cashCost.bill':
      '{bill} ngày {day}, {party}: {amount} bằng tiền mặt.',
    'cashCost.sameDay':
      'Tính chung với {bills} cùng ngày.',
    'citReturn.b4.cashSeen':
      'Trả bằng tiền mặt trong năm {year}: {amount}, chưa gồm ở đây.',
    'citReturn.b4.cashList':
      'Xem các hóa đơn',
    'dateGoes.title': 'Sau khi hủy, không thể nhập lại bút toán này vào đúng ngày của nó',
    'dateGoes.upTo': '{account} đã có bút toán đến ngày {date}.',
    'dateGoes.filed':
      'Nếu đã nộp tờ khai hoặc báo cáo có các số này, hãy hỏi kế toán trước.',
    'dateGoes.replaced':
      '{replacement} được soạn để thay bút toán này. Chỉ một trong hai được giữ lại trong sổ, nếu không số tiền sẽ bị tính hai lần. Nếu giữ chứng từ này thì không được ghi sổ {replacement}, hoặc phải hủy nó nếu đã ghi sổ.',
    'dateGoes.above':
      'Nếu chưa, phần lớn sai sót có thể sửa bằng một bút toán mới: hãy nhờ agent của bạn soạn, và để yêu cầu này chờ. Khi bút toán đó đã ghi sổ, hãy chọn “{keep}”: nếu vẫn hủy thì sai sót sẽ bị sửa hai lần.',
    'discountGoes.title': 'Chiết khấu trước thuế',
    'discountGoes.above':
      'Hóa đơn này có chiết khấu trước thuế. Hiện Pacioli chưa nhập lại được khoản chiết khấu đó. Hãy hỏi kế toán trước khi duyệt.',
    'keptVat.above':
      'Thuế GTGT có thể bị tính hai lần vào giá vốn hàng bán. Hãy hỏi kế toán trước khi duyệt.',
    'keptVat.title': 'Thuế GTGT của hóa đơn đã hủy',
    'beforeItsBill.title': 'Có ngày trước hóa đơn đã nhập trước đó',
    'beforeItsBill.titlePassed': 'Có ngày trước hàng xuất hoặc trả lại đã nhập trước đó',
    'beforeItsBill.above':
      'Nếu ghi sổ, hàng của hóa đơn mua hàng có thể bị sai giá vốn: {bills}.',
    'beforeItsBill.see': 'Xem chi tiết',
    'beforeItsBill.more': 'và {count} chứng từ khác',
    'costsNothing.below':
      '{item} tại {location} xuất với giá vốn 0: giá trị tồn kho ở đó đang âm ({worth}).',
    'costsNothing.belowPosted':
      '{item} tại {location} đã xuất với giá vốn 0: khi đó giá trị tồn kho ở đó bị âm.',
    'costsNothing.madeUp':
      '{item} tại {location} xuất với giá vốn 0: giá trị của lô này đã bù cho giá trị tồn kho bị âm trước đó.',
    'costsNothing.madeUpPosted':
      '{item} tại {location} đã xuất với giá vốn 0: giá trị của lô này đã bù cho giá trị tồn kho bị âm trước đó.',
    'costsNothing.several':
      'Các mặt hàng này xuất với giá vốn 0:',
    'costsNothing.severalPosted':
      'Các mặt hàng này đã xuất với giá vốn 0:',
    'costsNothing.belowRow':
      '{item} tại {location}: giá trị tồn kho ở đó đang âm ({worth})',
    'costsNothing.belowRowPosted':
      '{item} tại {location}: khi đó giá trị tồn kho ở đó bị âm',
    'costsNothing.madeUpRow':
      '{item} tại {location}: giá trị của lô này đã bù cho giá trị tồn kho bị âm trước đó',
    'costsNothing.madeUpRowPosted':
      '{item} tại {location}: giá trị của lô này đã bù cho giá trị tồn kho bị âm trước đó',
    'costsNothing.noAction':
      'Hàng nhập sau sẽ bù lại, bạn không cần làm gì.',
    'costsNothing.noAmount':
      'Vì vậy chứng từ không ghi số tiền nào vào sổ cái.',
    'stock.refPriceHelp':
      'Giá trên phiếu xuất chỉ để tham khảo: phiếu hạch toán theo giá vốn hàng tồn, hiển thị ở các dòng sổ cái.',
    'stock.movement.MaterialIssue': 'Xuất kho',
    'stock.movement.MaterialReceipt': 'Nhập kho',
    'stock.movement.MaterialTransfer': 'Chuyển kho',
    'stock.movement.Manufacture': 'Sản xuất',
    'stock.valuation.FIFO': 'nhập trước, xuất trước (FIFO)',
    'stock.valuation.MovingAverage': 'bình quân di động',
    // #22: the import source (approver pages) and the CSV imports page.
    'nav.csvImports': 'Nhập CSV',
    'importSource.from': 'Nhập từ {mapping}',
    'importSource.fromFile': 'Nhập từ tệp CSV',
    'importSource.number': 'số chứng từ gốc {number}',
    'importSource.on': 'ngày {date}',
    'importSource.unsigned':
      'Không thuộc nội dung được duyệt: đọc từ bản ghi nhập.',
    'claimReceipts.without.other':
      '{count} trong {lines} dòng không có hóa đơn, biên lai (lý do ghi ở diễn giải).',
    'claimReceipts.onlyLine':
      'Dòng duy nhất không có hóa đơn, biên lai (lý do ghi ở diễn giải).',
    'claimReceipts.batch.other':
      '{count} đề nghị thanh toán có dòng không có hóa đơn, biên lai (xem các chứng từ bên dưới).',
    'csvImports.title': 'Nhập CSV',
    'csvImports.intro':
      'Agent nhập tệp CSV theo một ánh xạ đã lưu (import_csv). Trang này cho xem các ánh xạ và những gì đã nhập; trang không nhập gì.',
    'csvImports.mapping': 'Ánh xạ',
    'csvImports.allMappings': 'Tất cả ánh xạ',
    'csvImports.mappingsTitle': 'Ánh xạ đã lưu',
    'csvImports.noMappings':
      'Chưa có ánh xạ nào. Agent lưu ánh xạ bằng set_csv_mapping.',
    'csvImports.makes': 'Tạo: {type}',
    'csvImports.type.Party': 'đối tượng',
    'csvImports.type.Item': 'mặt hàng',
    'csvImports.type.SalesInvoice': 'hóa đơn bán hàng (nháp)',
    'csvImports.type.PurchaseInvoice': 'hóa đơn mua hàng (nháp)',
    'csvImports.delimiter': 'Dấu phân cách: {value}',
    'csvImports.delimiter.comma': 'dấu phẩy',
    'csvImports.delimiter.semicolon': 'dấu chấm phẩy',
    'csvImports.delimiter.tab': 'tab',
    'csvImports.dates': 'ngày theo {format}',
    'csvImports.decimal': 'dấu thập phân "{sign}"',
    'csvImports.missing':
      'Trường bắt buộc chưa được ánh xạ: {fields}. Nhập với ánh xạ này sẽ bị từ chối.',
    'csvImports.col.field': 'Trường',
    'csvImports.col.from': 'Lấy từ',
    'csvImports.col.notes': 'Ghi chú',
    'csvImports.fromColumn': 'cột "{column}"',
    'csvImports.fromConstant': 'luôn là "{value}"',
    'csvImports.fromEmpty': 'để trống',
    'csvImports.inverted': 'đổi dấu',
    'csvImports.ownDateFormat': 'ngày theo {format}',
    'csvImports.historyTitle': 'Thay đổi của {mapping}',
    'csvImports.added': 'Đã lưu',
    'csvImports.changed': 'Đã thay đổi',
    'csvImports.importsTitle': 'Các lần nhập',
    'csvImports.importCount.other': '{count} lần nhập',
    'csvImports.importCountLatest': '{count} lần nhập gần nhất',
    'csvImports.noImports': 'Chưa nhập gì.',
    'csvImports.col.when': 'Thời điểm',
    'csvImports.col.mapping': 'Ánh xạ',
    'csvImports.col.file': 'Tệp',
    'csvImports.col.counts': 'Số dòng',
    'csvImports.col.documents': 'Đã tạo',
    'csvImports.dryRun': 'Chạy thử',
    'csvImports.noDocuments': 'không có',
    'csvImports.lines.other': '{count} dòng',
    'csvImports.count.created.other': '{count} đã tạo',
    'csvImports.count.wouldCreate.other': '{count} sẽ được tạo',
    'csvImports.count.existing.other': '{count} đã có',
    'csvImports.count.repeated.other': '{count} lặp lại trong tệp',
    'csvImports.count.refused.other': '{count} bị từ chối',
    'csvImports.more.other': '{count} nữa',
    // #21: the till (lib/till.ts; the till routes, agent-tools/VIEW.md).
    'nav.till': 'Quầy bán hàng',
    'nav.tillSell': 'Bán hàng',
    'nav.tillClose': 'Đóng ca',
    'nav.tillSessions': 'Các ca bán hàng',
    'till.title': 'Quầy bán hàng',
    'till.ownerRun': 'Bất kỳ ai đứng ở màn hình này đều có thể phê duyệt.',
    'till.ownerRunNamed': 'Đăng nhập với tên {name}.',
    'till.ownerRunHelp':
      'Quầy này đăng nhập bằng mã người duyệt, nên ngoài bán hàng còn có thể phê duyệt và ghi sổ. Chỉ dùng ở cửa hàng do chủ trực tiếp đứng quầy, và đăng xuất trước khi rời quầy.',
    'till.toClose': 'Đóng ca',
    'till.toSessions': 'Các ca bán hàng',
    'till.toTill': 'Về quầy bán hàng',
    'till.noTill':
      'Chưa thiết lập quầy nào. Một quầy là một hồ sơ POS có tài khoản tiền mặt và các phương thức thanh toán.',
    'till.pick': 'Quầy',
    'till.keys':
      'Phím tắt: F2 quét hoặc tìm · F4 tính tiền · F8 bán · F9 bán và in biên nhận · Esc xóa ô tìm.',
    'till.sessionLine': 'Ca {session}, mở lúc {at} bởi {cashier}',
    'till.salesCount.other': '{count} lượt bán',
    'till.open.title': 'Mở {till}',
    'till.open.intro':
      'Đếm tiền mặt trong ngăn kéo. Pacioli so sánh với số tiền ca trước để lại: {amount}, số đếm khi đóng ca {session}.',
    'till.open.difference': 'Chênh lệch',
    'till.open.differenceHelp':
      'Chênh lệch được ghi nhận cùng lúc mở ca, không ghi sổ. Chưa có gì được ghi sổ cho đến khi việc đóng ca được phê duyệt.',
    'till.open.send': 'Mở ca',
    'till.open.introCashOut':
      'Đếm tiền mặt trong ngăn kéo. Pacioli so sánh với số tiền ca trước để lại: {amount}, số đếm khi đóng ca {session} trừ {cashOut} đã rút ra.',
    'till.open.introFirst':
      'Đếm tiền mặt trong ngăn kéo. Đây là ca đầu tiên của quầy, nên chưa có số đếm trước đó để so sánh.',
    'till.open.leftBy': 'Ca {session} để lại',
    'till.open.differsMore':
      'Số tiền đếm khi mở ca nhiều hơn {amount} so với số tiền ca {session} để lại ({expected}). Chênh lệch được ghi nhận cùng ca.',
    'till.open.differsLess':
      'Số tiền đếm khi mở ca ít hơn {amount} so với số tiền ca {session} để lại ({expected}). Chênh lệch được ghi nhận cùng ca.',
    'till.diff.more': 'nhiều hơn {amount}',
    'till.diff.less': 'ít hơn {amount}',
    'till.diff.none': 'Không có',
    'till.session.openingDiffers':
      'Số đếm khi mở ca {opening}: {difference} so với số tiền ca {session} để lại ({expected}).',
    'till.session.openingSame':
      'Số đếm khi mở ca {opening}: bằng số tiền ca {session} để lại.',
    'till.session.openingFirst':
      'Số đếm khi mở ca {opening}: đây là ca đầu tiên của quầy, nên chưa có số đếm trước đó để so sánh.',
    'till.count.denomination': 'Mệnh giá',
    'till.count.count': 'Số tờ/xu',
    'till.count.value': 'Thành tiền',
    'till.count.total': 'Đếm được',
    'till.updating': 'Đang cập nhật tổng tiền…',
    'till.pay.cashReceived': '{method} khách đưa',
    'till.pay.quick': 'Số tiền mặt nhanh',
    'till.pay.quickLabel': 'Khách đưa: {amount}',
    'till.pay.exact': 'Vừa đủ {amount}',
    'till.pay.another': 'Trả cách khác:',
    'till.count.how': 'Cách đếm',
    'till.count.byNote': 'Theo tờ',
    'till.count.byTotal': 'Theo tổng',
    'till.count.totalLabel': 'Tổng tiền mặt đếm được',
    'till.count.totalBad':
      'Hãy nhập tổng là một số tiền, không có nhiều chữ số thập phân hơn loại tiền này.',
    'till.count.asTotal': 'Đếm theo tổng: {amount}',
    'till.ownerRunAddCashier': 'Thêm thu ngân',
    'till.ownerRunDismiss': 'Đã hiểu',
    'till.clear': 'Xóa lượt bán',
    'till.total.new': 'Tổng mới',
    'till.total.before': 'Tổng trước đó',
    'till.total.needCustomer': 'Hãy chọn khách hàng để xem tổng tiền.',
    'till.total.fixLines':
      'Hãy sửa các dòng được đánh dấu ở trên để xem tổng tiền.',
    'till.total.retry':
      'Chưa tính được tổng tiền. Nhấn Tính tiền (F4) để thử lại.',
    'till.count.totalDigits': 'Chỉ nhập chữ số, ví dụ 1180000.',
    'till.section.countsTotal': 'Số đếm',
    'till.count.whole': 'Số tờ/xu phải là số nguyên.',
    'till.scan.label': 'Quét mã hoặc tìm hàng',
    'till.scan.results': 'Hàng tìm được',
    'till.scan.none': 'Không có hàng nào có mã hoặc tên “{code}”.',
    'till.scan.added': 'Đã thêm: {item}',
    'till.scan.available': 'Còn {quantity} {unit}',
    'till.cart.empty': 'Chưa có hàng nào trong lượt bán này.',
    'till.cart.line': 'Dòng {n}',
    'till.cart.quantityOf': 'Số lượng {item}',
    'till.cart.rateOf': 'Đơn giá {item}',
    'till.cart.discountOf': '% chiết khấu cho {item}',
    'till.cart.remove': 'Bỏ {item}',
    'till.col.item': 'Hàng',
    'till.col.quantity': 'Số lượng',
    'till.col.rate': 'Đơn giá',
    'till.col.discount': '% chiết khấu',
    'till.col.actions': 'Thao tác',
    'till.col.invoice': 'Hóa đơn',
    'till.col.time': 'Thời gian',
    'till.col.customer': 'Khách hàng',
    'till.col.total': 'Tổng',
    'till.col.paidBy': 'Thanh toán bằng',
    'till.col.method': 'Phương thức',
    'till.col.account': 'Tài khoản',
    'till.col.opening': 'Đầu ca',
    'till.col.taken': 'Đã thu',
    'till.col.refunded': 'Đã trả lại',
    'till.col.expected': 'Dự kiến',
    'till.col.session': 'Ca',
    'till.col.till': 'Quầy',
    'till.col.cashier': 'Thu ngân',
    'till.col.opened': 'Mở lúc',
    'till.col.closed': 'Đóng lúc',
    'till.col.sales': 'Lượt bán',
    'till.col.status': 'Trạng thái',
    'till.col.tie': 'Đối chiếu sổ',
    'till.issue.empty': 'Hãy thêm hàng trước.',
    'till.issue.quantity': 'Số lượng phải là số lớn hơn 0.',
    'till.issue.rate': 'Đơn giá phải là số, từ 0 trở lên.',
    'till.issue.discount': 'Chiết khấu là phần trăm từ 0 đến 100.',
    'till.issue.stock': 'Chỉ còn {available} {unit}.',
    'till.customer': 'Khách hàng',
    'till.customerRequiredDefault':
      'Hãy chọn khách hàng. Khách hàng mặc định của quầy này là “{name}”.',
    'till.wait.closing':
      'Ca {session} đã đóng và đang chờ chủ duyệt. Khi chủ duyệt và ghi sổ, bạn có thể mở ca của mình.',
    'till.wait.approved':
      'Việc đóng ca {session} đã được duyệt. Khi chủ ghi sổ, bạn có thể mở ca của mình.',
    'till.wait.rejected':
      'Chủ đã từ chối việc đóng ca {session}. Hãy hỏi chủ về việc này: bạn có thể mở ca của mình khi việc đóng ca được duyệt và ghi sổ.',
    'till.wait.closingApprover':
      'Ca {session} đã đóng. Hãy duyệt việc đóng ca rồi ghi sổ để quầy có thể mở lại.',
    'till.wait.approvedApprover':
      'Việc đóng ca {session} đã được duyệt. Hãy ghi sổ để quầy có thể mở lại.',
    'till.wait.rejectedApprover':
      'Việc đóng ca {session} đã bị từ chối. Hãy sửa chỗ sai rồi yêu cầu duyệt lại trên trang của ca.',
    'till.wait.reviewClosing': 'Xem lại việc đóng ca ({batch})',
    'till.wait.postClosing': 'Ghi sổ việc đóng ca ({batch})',
    'till.wait.openSession': 'Đến trang ca {session}',
    'till.customerDefault':
      'Đây là khách hàng mặc định của quầy: hãy nhờ chủ sửa lại hoặc đặt khách hàng mặc định khác.',
    'till.customerDefaultOwner':
      'Đây là khách hàng mặc định của quầy: agent của bạn có thể đặt khách hàng khác bằng set_till_settings.',
    'till.wait.sessionOpen':
      'Ca trước của quầy này chưa được ghi sổ. Khi việc đóng ca được duyệt và ghi sổ, bạn có thể mở ca mới.',
    'till.coupon': 'Mã giảm giá',
    'till.points': 'Điểm thưởng muốn dùng',
    'till.paper.title': 'Nhập từ biên nhận giấy?',
    'till.paper.number': 'Số biên nhận giấy',
    'till.paper.soldAt': 'Bán lúc',
    'till.paper.help':
      'Dành cho lượt bán đã ghi ra giấy khi không kết nối được Pacioli: được nhập vào ca này, theo thời điểm đã bán.',
    'till.price': 'Tính tiền',
    'till.couponNotApplied': 'Mã giảm giá {code} không được áp dụng: {message}',
    // Issue 327: no use of the coupon is left (lib/couponUses).
    'till.couponLimit.allows.other': 'Mã giảm giá {code} không được áp dụng: mã cho phép dùng {count} lần',
    'till.couponLimit.used.other': 'đã dùng {count} lần',
    'till.couponLimit.held.other': '{count} lần do lượt bán đang chờ tại quầy giữ',
    'till.couponLimit.usedAndHeld': '{allows}; {used} và {held}. Giá đang tính là giá không có mã.',
    'till.couponLimit.usedOrHeld': '{allows}; {part}. Giá đang tính là giá không có mã.',
    'till.pay.title': 'Thanh toán',
    'till.pay.rest': 'Phần còn lại',
    'till.pay.due': 'Còn phải trả: {amount}',
    'till.pay.change': 'Tiền thối: {amount}',
    'till.pay.nonCashOver':
      'Chỉ tiền mặt mới được vượt tổng tiền: hãy giảm số tiền thẻ hoặc chuyển khoản.',
    'till.pay.badAmount': 'Có số tiền không phải là số.',
    'till.sell': 'Bán',
    'till.sellPrint': 'Bán và in biên nhận',
    'till.draftsOnly':
      'Lượt bán được lưu dưới dạng bản nháp. Chưa có gì được ghi sổ cho đến khi đóng ca và được phê duyệt.',
    'till.done': 'Đã ghi nhận lượt bán {invoice}. Tiền thối: {change}.',
    'till.print': 'In biên nhận',
    'till.next': 'Lượt bán tiếp',
    'till.receipt.title': 'Biên nhận bán hàng',
    'till.receipt.returnTitle': 'Biên nhận hoàn tiền',
    'till.receipt.number': 'Số {number}',
    'till.receipt.session': 'ca {session}, {till}',
    'till.receipt.customer': 'Khách hàng: {customer}',
    'till.receipt.net': 'Trước thuế',
    'till.receipt.discount': 'Chiết khấu',
    'till.receipt.discountInclTax': 'Chiết khấu đã gồm thuế',
    'till.receipt.discountInclGst': 'Chiết khấu đã gồm GST',
    'till.receipt.tax': 'Thuế',
    'till.receipt.loyalty': 'Điểm thưởng ({points})',
    'till.receipt.total': 'Tổng cộng',
    'till.receipt.change': 'Tiền thối',
    'till.receipt.notInvoice': 'Biên nhận này không phải là hóa đơn.',
    'till.receipt.vatFollows':
      'Hóa đơn GTGT (hóa đơn điện tử) được xuất riêng.',
    'till.receipt.thanks': 'Cảm ơn quý khách.',
    'till.sales.title': 'Các lượt bán trong ca',
    'till.sales.none': 'Chưa có lượt bán nào trong ca.',
    'till.sales.return': 'Trả lại',
    'till.sales.paper': 'Giấy {number}',
    'till.sales.discard': 'Hủy bỏ',
    'till.sales.discarded': 'Đã hủy bỏ bởi {by}: {reason}',
    'till.discard.title': 'Hủy bỏ lượt bán {invoice}?',
    'till.discard.body':
      'Bản nháp hóa đơn, khoản thu tiền và phiếu xuất kho của lượt bán bị hủy bỏ, và việc ai hủy bỏ, vì sao được ghi lại. Lượt bán trong cùng ca được hoàn tác theo cách này, không phải bằng hàng trả lại.',
    'till.discard.reason': 'Lý do',
    'till.discard.reasonNeeded': 'Hãy ghi lý do, vài chữ là đủ.',
    'till.discard.send': 'Hủy bỏ lượt bán',
    'till.return.title': 'Trả lại hàng của lượt bán trước',
    'till.return.notFound':
      'Không có lượt bán tại quầy số {invoice} để nhận trả ở đây: hãy kiểm tra số trên biên nhận.',
    'till.return.invoice': 'Số hóa đơn',
    'till.return.find': 'Tìm',
    'till.return.sameSession':
      '{invoice} là lượt bán trong ca này: hãy hủy bỏ nó ở danh sách phía trên thay vì trả lại.',
    'till.return.redeemedPoints':
      '{invoice} chưa thể trả lại trong Pacioli vì đã được thanh toán bằng điểm thưởng.',
    'till.return.redeemedPointsDo':
      'Đừng hoàn tiền, và hãy hỏi chủ cửa hàng.',
    'till.return.redeemedPointsDoOwner':
      'Đừng hoàn tiền.',
    'till.taxSale.what':
      '{invoice} không thể ghi sổ: thuế của {item} là {tax}, loại dùng cho mua vào.',
    'till.taxSale.fix':
      'Hãy nhờ agent của bạn đặt thuế của {item} thành {takes} (update_item).',
    'till.taxSale.fixPick':
      'Hãy nhờ agent của bạn đặt một mẫu thuế bán ra cho {item} (update_item).',
    'till.taxSale.open':
      'Khi thuế của mặt hàng đã đúng, hãy hủy bỏ lượt bán {invoice} trong danh sách bên dưới, nhập lại tại đây, rồi đóng ca.',
    'till.taxSale.discard':
      'Hãy hủy bỏ lượt bán {invoice}, rồi gửi lại yêu cầu duyệt.',
    'till.taxSale.againHere':
      'Khách đã trả tiền: hãy nhập lại với cùng mặt hàng và cách thanh toán ({paid}).',
    'till.taxSale.againNext':
      'Quầy đã kiểm tiền, nên hãy nhập lại lượt bán này ở ca sau, với cùng mặt hàng và cách thanh toán ({paid}). Khách đã trả tiền rồi.',
    'till.taxSale.counts':
      'Khi đó ca này thừa {cash}, và ca sau thiếu đúng số đó.',
    'till.taxSale.day':
      'Giữ đúng ngày bán, {day}: mở mục “{paper}” và nhập ngày đó vào ô “{field}”.',
    'till.taxSale.clears':
      'Nếu hai lần kiểm tiền rơi vào hai tháng khác nhau, mỗi tháng có phần chênh lệch riêng. Khi cả hai ca đã ghi sổ, hãy nhờ agent của bạn lập một bút toán {cash} để tất toán: Nợ {debit}, Có {credit}.',
    'till.taxSale.counted':
      'Lượt bán {invoice} đã bị hủy bỏ sau khi quầy kiểm tiền, vì thuế của {item} là {tax}, loại dùng cho mua vào.',
    'till.taxSale.paidBy':
      '{amount} bằng {method}',
    'till.taxSale.button':
      'Hủy bỏ lượt bán',
    'till.taxSale.title':
      'Hủy bỏ lượt bán {invoice}?',
    'till.taxSale.body':
      'Lượt bán và các khoản thanh toán của nó bị xóa; người thực hiện và lý do được ghi lại.',
    'till.taxSale.endsApproval':
      'Việc này chấm dứt phê duyệt của ca: không còn gì được ghi sổ theo phê duyệt đó, và phần còn lại phải được duyệt lại.',
    'till.taxSale.waiting':
      'Các lượt bán sau phải chờ cùng: {sales}.',
    'till.held.what':
      '{invoice} là phiếu trả hàng của {sale}, giao dịch đã thanh toán bằng điểm thưởng. Pacioli chưa thể ghi sổ phiếu trả hàng như vậy. Đã hoàn {paid}, trong đó {over} là hoàn thừa.',
    'till.held.whatOver':
      '{invoice} là phiếu trả hàng của {sale} đã hoàn nhiều hơn số tiền khách trả cho hàng đó, nên không thể ghi sổ. Đã hoàn {paid}, trong đó {over} là hoàn thừa.',
    'till.held.whatStale':
      '{invoice} là phiếu trả hàng của {sale}. Phiếu đã hoàn {paid}, nhưng với các phiếu trả hàng khác của {sale} như hiện nay, phiếu này hoàn {now}, nên không thể ghi sổ như đã được phê duyệt.',
    'till.held.staleThen':
      'Sau khi hủy bỏ, hãy lập lại phiếu trả hàng ở ca sau, với cùng cách hoàn tiền. Phiếu mới sẽ hoàn {now}. Khách đã nhận {paid}: chỉ đưa thêm {more}. Nếu đã hoàn bằng tiền mặt, lần kiểm đếm tới sẽ thừa {paid}, vì số tiền đó đã ra khỏi ngăn kéo.',
    'till.held.staleThenNothing':
      'Sau khi hủy bỏ, hãy lập lại phiếu trả hàng ở ca sau, với cùng cách hoàn tiền. Phiếu mới sẽ hoàn {now}. Đừng đưa thêm tiền: khách đã nhận {paid}. Nếu đã hoàn bằng tiền mặt, lần kiểm đếm tới sẽ thừa {now}, vì số tiền đó đã ra khỏi ngăn kéo.',
    'till.changed.what':
      '{invoice}, phiếu trả hàng của {sale}, đã hoàn {paid}, nhưng nay hoàn {now}, chẳng hạn vì một phiếu trả hàng trước đó của {sale} trong ca này đã bị hủy bỏ. Phiếu không thể ghi sổ như hiện có.',
    'till.changed.handOver':
      'Hãy hủy bỏ và ghi lại phiếu này trước khi đóng ca. Khách đã nhận {paid}: chỉ đưa thêm {more}.',
    'till.changed.whatPoints':
      '{invoice}, phiếu trả hàng của {sale}, nay hoàn {now}, không phải {saved} như trên biên nhận, chẳng hạn vì một phiếu trả hàng trước đó của {sale} trong ca này đã bị hủy bỏ. Số tiền {paid} vẫn như cũ. Phiếu không thể ghi sổ như hiện có.',
    'till.changed.pointsToo':
      'Điểm thưởng cũng thay đổi: nay {now}, không phải {saved} như trên biên nhận.',
    'till.changed.samePoints':
      'Hãy hủy bỏ và ghi lại phiếu này trước khi đóng ca, để biên nhận khớp với điểm của khách. Đừng đưa thêm tiền.',
    'till.changed.short':
      'Hãy hủy bỏ và ghi lại phiếu này trước khi đóng ca. Đừng đưa thêm tiền: khách đã nhận thừa {short}, nên lần kiểm đếm sẽ thiếu đúng số đó.',
    'till.held.overThen':
      'Sau khi hủy bỏ, hãy lập lại phiếu trả hàng với cùng cách hoàn tiền để sổ sách ghi nhận. Đừng đưa thêm tiền: khách đã nhận rồi. Nếu đã hoàn bằng tiền mặt, lần kiểm đếm tới sẽ thừa đúng số tiền của phiếu mới.',
    'till.held.outsidePositive':
      'Trong đó {amount} đã hoàn qua {method}. Việc hủy bỏ không ghi sổ khoản này. Sau đó hãy lập lại phiếu trả hàng một lần, hoàn qua {method}. Khách đã nhận số tiền đó: chỉ đưa thêm phần phiếu mới hoàn nhiều hơn. Nếu phiếu mới hoàn ít hơn, ghi sổ phần chênh lệch khi có dòng sao kê ngân hàng, hoặc bằng một bút toán do chủ doanh nghiệp phê duyệt.',
    'till.held.inBatchPositive':
      '{invoice} trong lô này là phiếu trả hàng của {sale} đã lưu với số lượng dương, nên chiết khấu và thuế bị tính ngược. Phiếu này không thể ghi sổ, nên lô này không thể ghi sổ hết các chứng từ.',
    'till.held.positiveThen':
      'Sau khi hủy bỏ, hãy lập lại phiếu trả hàng với cùng cách hoàn tiền để sổ sách ghi nhận. Khách đã nhận {paid}: chỉ đưa thêm phần phiếu mới hoàn nhiều hơn số đó. Nếu đã hoàn bằng tiền mặt, lần kiểm đếm tới sẽ thừa, vì số tiền đó đã ra khỏi ngăn kéo từ trước.',
    'till.held.whatPositive':
      '{invoice} là phiếu trả hàng của {sale} đã lưu với số lượng dương, nên chiết khấu và thuế bị tính ngược và phiếu không thể ghi sổ. Đã hoàn {paid} cho phiếu này.',
    'till.held.askOwner':
      'Hãy nhờ chủ cửa hàng hủy bỏ phiếu này.',
    'till.held.discard':
      'Hãy hủy bỏ {invoice}, rồi đóng ca. Số đã hoàn bằng tiền mặt sẽ hiện là tiền thiếu khi kiểm đếm.',
    'till.held.discardAsk':
      'Hãy hủy bỏ {invoice}, rồi yêu cầu phê duyệt lại. Số đã hoàn bằng tiền mặt sẽ hiện là tiền thiếu.',
    'till.held.post':
      'Hãy ghi sổ lô đã duyệt: lô sẽ dừng ở {invoice}. Sau đó hủy bỏ {invoice} trên trang của ca này.',
    'till.held.keyReplaced':
      'Mã người duyệt hiện dùng không kiểm tra được phê duyệt của ca này, và không có ghi nhận ca được duyệt bằng mã nào. Vì vậy lô của ca không thể ghi sổ và {invoice} không thể hủy bỏ. Hiện chưa thể hoàn tất ca này.',
    'till.held.overKeyReplaced':
      'Mã người duyệt hiện tại không kiểm tra được việc duyệt ca này, nên không chứng từ nào của ca ghi sổ được, và không thể hủy bỏ {invoice}. Hiện chưa thể hoàn tất ca này.',
    'till.outsideBooks':
      'Đã hoàn {amount} qua {method} cho {sale}. Phiếu trả hàng {invoice} không thể ghi sổ và đã bị hủy bỏ; việc hủy bỏ không ghi sổ khoản tiền này.',
    'till.outsideBooks.record':
      'Nếu sổ sách chưa có khoản này, hãy ghi sổ khi có dòng sao kê ngân hàng, hoặc bằng một bút toán do chủ doanh nghiệp phê duyệt.',
    'till.outsideBooks.cash':
      'Đã hoàn {amount} bằng tiền mặt cho {sale}. Phiếu trả hàng {invoice} không thể ghi sổ và đã bị hủy bỏ, nên sổ sách chưa ghi nhận hàng trả lại.',
    'till.outsideBooks.again':
      'Nếu chưa lập lại, hãy lập lại phiếu trả hàng một lần, hoàn qua {method}. Đừng đưa thêm tiền: khách đã nhận rồi.',
    'till.outsideBooks.againCash':
      'Nếu chưa lập lại, hãy lập lại phiếu trả hàng một lần, hoàn bằng tiền mặt. Đừng đưa thêm tiền: khách đã nhận rồi.',
    'till.outsideBooks.againPositiveCash':
      'Nếu chưa lập lại, hãy lập lại phiếu trả hàng một lần, hoàn bằng tiền mặt. Khách đã nhận {amount}: chỉ đưa thêm phần phiếu mới hoàn nhiều hơn số đó.',
    'till.outsideBooks.againPositive':
      'Nếu chưa lập lại, hãy lập lại phiếu trả hàng một lần, hoàn qua {method}. Khách đã nhận {amount}: chỉ đưa thêm phần phiếu mới hoàn nhiều hơn số đó.',
    'till.outsideBooks.madeAgain':
      'Phiếu này đã được lập lại là {again}. Nếu sổ sách chưa có {over} còn lại, hãy ghi sổ khi có dòng sao kê ngân hàng, hoặc bằng một bút toán do chủ doanh nghiệp phê duyệt.',
    'till.outsideBooks.otherWay':
      'Phiếu này đã được lập lại là {again}, nhưng ghi nhận phương thức hoàn tiền khác với cách tiền đã được hoàn. Chủ doanh nghiệp hoặc kế toán phải sửa lại.',
    'till.outsideBooks.cashAgain':
      '{invoice} đã được lập lại là {again}.',
    'till.outsideBooks.againStale':
      'Nếu chưa lập lại, hãy lập lại phiếu trả hàng một lần, hoàn qua {method}: phiếu mới hoàn {now}. Khách đã nhận {amount}: chỉ đưa thêm {more}.',
    'till.outsideBooks.againStaleCash':
      'Nếu chưa lập lại, hãy lập lại phiếu trả hàng một lần, hoàn bằng tiền mặt: phiếu mới hoàn {now}. Khách đã nhận {amount}: chỉ đưa thêm {more}.',
    'till.outsideBooks.againStaleNothing':
      'Nếu chưa lập lại, hãy lập lại phiếu trả hàng một lần, hoàn qua {method}: phiếu mới hoàn {now}. Đừng đưa thêm tiền: khách đã nhận {amount}.',
    'till.outsideBooks.againStaleNothingCash':
      'Nếu chưa lập lại, hãy lập lại phiếu trả hàng một lần, hoàn bằng tiền mặt: phiếu mới hoàn {now}. Đừng đưa thêm tiền: khách đã nhận {amount}.',
    'till.outsideBooks.staleOverCash':
      'Lần kiểm đếm tới sẽ thừa {over}, vì số tiền đó đã ra khỏi ngăn kéo.',
    'till.outsideBooks.over':
      'Ghi sổ {over} còn lại khi có dòng sao kê ngân hàng, hoặc bằng một bút toán do chủ doanh nghiệp phê duyệt.',
    'till.outsideBooks.overCash':
      'Lần kiểm đếm tới sẽ thừa đúng số tiền của phiếu mới.',
    'till.held.outside':
      'Trong đó {amount} đã hoàn qua {method}. Việc hủy bỏ không ghi sổ khoản này: nếu sổ sách chưa có, hãy ghi sổ khi có dòng sao kê ngân hàng, hoặc bằng một bút toán do chủ doanh nghiệp phê duyệt.',
    'till.held.outsideOver':
      'Trong đó {amount} đã hoàn qua {method}. Việc hủy bỏ không ghi sổ khoản này. Sau đó hãy lập lại phiếu trả hàng một lần, hoàn qua {method}. Đừng đưa thêm tiền: khách đã nhận rồi. Ghi sổ {over} còn lại khi có dòng sao kê ngân hàng, hoặc bằng một bút toán do chủ doanh nghiệp phê duyệt.',
    'till.held.discardKeyReplaced':
      'Ca này được phê duyệt bằng mã người duyệt đã bị thay, nên không có gì được ghi sổ theo phê duyệt đó. Hủy bỏ {invoice} sẽ chấm dứt hẳn phê duyệt này, kể cả khi dùng lại mã cũ. Sau đó hãy yêu cầu phê duyệt lại: phần còn lại cần phê duyệt mới.',
    'till.held.discarded':
      'Đã hủy bỏ {invoice}. Không tải lại được ca này.',
    'till.held.inBatch':
      '{invoice} trong lô này là phiếu trả hàng của {sale}, giao dịch đã thanh toán bằng điểm thưởng. Pacioli chưa thể ghi sổ phiếu trả hàng như vậy, nên lô này không thể ghi sổ hết các chứng từ.',
    'till.held.inBatchOver':
      '{invoice} trong lô này là phiếu trả hàng của {sale} hoàn nhiều hơn số tiền khách trả cho hàng đó. Phiếu này không thể ghi sổ, nên lô này không thể ghi sổ hết các chứng từ.',
    'till.held.inBatchReject':
      'Hãy từ chối lô này, rồi hủy bỏ {invoice} trên trang của ca.',
    'till.held.inBatchPost':
      'Hãy ghi sổ lô này trước: lô sẽ dừng ở {invoice}. Sau đó hủy bỏ {invoice} trên trang của ca.',
    'till.held.inBatchSession':
      'Trang của ca cho biết cần làm gì tiếp theo.',
    'till.held.openSession':
      'Mở ca {session}',
    'till.held.after':
      'Hãy hủy bỏ {first} trước. Sau đó {invoice} cũng có thể hủy bỏ tại đây.',
    'till.held.openBatch': 'Mở lô {batch}',
    'till.held.reject':
      'Hãy từ chối lô của ca, rồi hủy bỏ {invoice} trên trang của ca này.',
    'till.held.button':
      'Hủy bỏ phiếu trả hàng',
    'till.held.title':
      'Hủy bỏ phiếu trả hàng {invoice}?',
    'till.held.body':
      'Phiếu trả hàng và khoản hoàn tiền của nó sẽ bị xóa, và người thực hiện cùng lý do được ghi lại. Số {paid} đã được hoàn cho khách. Nếu hoàn bằng tiền mặt, số này hiện là tiền thiếu.',
    'till.held.bodyApproved':
      'Phiếu trả hàng và khoản hoàn tiền của nó sẽ bị xóa, và người thực hiện cùng lý do được ghi lại. Việc này chấm dứt phê duyệt của ca: không còn gì được ghi sổ theo phê duyệt đó, và phần còn lại cần phê duyệt mới. Số {paid} đã được hoàn cho khách. Nếu hoàn bằng tiền mặt, số này hiện là tiền thiếu.',
    'till.held.bodyKeyReplaced':
      'Phiếu trả hàng và khoản hoàn tiền của nó sẽ bị xóa, và người thực hiện cùng lý do được ghi lại. Việc này chấm dứt hẳn phê duyệt của ca, kể cả khi dùng lại mã cũ: không còn gì được ghi sổ theo phê duyệt đó, và phần còn lại cần phê duyệt mới. Số {paid} đã được hoàn cho khách. Nếu hoàn bằng tiền mặt, số này hiện là tiền thiếu.',
    'till.return.notPosted':
      '{invoice} chưa được ghi sổ. Có thể trả lại khi việc đóng ca của nó đã được phê duyệt và ghi sổ.',
    'till.return.of': 'Trả lại theo {invoice} ({customer})',
    'till.return.sold': 'Đã bán',
    'till.return.returnable': 'Có thể trả lại',
    'till.return.quantity': 'Trả lại',
    'till.return.quantityOf': 'Số lượng {item} trả lại',
    'till.return.tooMany':
      'Có số lượng vượt mức có thể trả lại, hoặc không phải là số.',
    'till.return.refundBy': 'Hoàn tiền bằng',
    'till.return.send': 'Ghi nhận hàng trả lại',
    'till.return.byPacioli':
      'Pacioli tính số tiền hoàn theo đơn giá, chiết khấu và thuế của lượt bán gốc.',
    'till.notRecorded.title': 'Chưa ghi nhận: không kết nối được Pacioli',
    'till.notRecorded.body':
      'Pacioli không phản hồi, nên {what} có thể chưa được ghi nhận. Mọi thứ đã nhập vẫn còn ở đây.',
    'till.notRecorded.what.sale': 'lượt bán này',
    'till.notRecorded.what.open': 'việc mở ca',
    'till.notRecorded.what.close': 'việc đóng ca',
    'till.notRecorded.what.discard': 'việc hủy bỏ',
    'till.notRecorded.what.return': 'hàng trả lại này',
    'till.notRecorded.same':
      'Thử lại sẽ gửi đúng yêu cầu cũ. Nếu Pacioli đã nhận được, nó không bị ghi nhận hai lần.',
    'till.notRecorded.paper':
      'Nếu vẫn không kết nối được Pacioli, hãy viết biên nhận giấy và nhập lại sau trong ca này.',
    'till.notRecorded.detail': 'Chuyện gì đã xảy ra: {detail}',
    'till.notRecorded.key': 'Yêu cầu {key}',
    'till.notRecorded.retry': 'Thử lại',
    // #79: a till's refusal read again (a wait, not an error).
    'till.wait.retry': 'Thử lại',
    'till.wait.toTill': 'Đến quầy bán hàng',
    'till.notRecorded.trying': 'Đang thử…',
    'till.close.title': 'Đóng ca',
    'till.close.none': 'Không có ca nào đang mở.',
    'till.close.pick': '{session}: {till}, {cashier}',
    'till.close.notOpen': 'Ca này không còn mở: {status}.',
    'till.close.toBatch': 'Phê duyệt {batch} của ca',
    'till.close.expected': 'Dự kiến, theo phương thức thanh toán',
    'till.close.nonCash':
      'Tiền thẻ và chuyển khoản được đối chiếu với sao kê ngân hàng, không đếm ở đây.',
    'till.close.count': 'Đếm tiền mặt',
    'till.close.cashOutTo': 'Rút tiền mặt về',
    'till.close.noCashOut': 'Không rút tiền',
    'till.close.cashOutAmount': 'Số tiền rút',
    'till.close.cashOutBad': 'Số tiền rút không phải là số.',
    'till.close.cashOutAccount': 'Hãy chọn nơi nhận tiền.',
    'till.close.cashOutMore': 'Số tiền rút nhiều hơn số đếm được.',
    'till.close.check': 'Kiểm tra số đếm',
    'till.close.ownerCounts':
      'Đây là ca của thu ngân {cashier}',
    'till.close.ownerCountsSecond':
      'Nếu bạn kiểm đếm và đóng ca, bạn được ghi cùng {cashier} là người lập yêu cầu. Công ty này yêu cầu người duyệt thứ hai, nên bạn sẽ không được duyệt: người duyệt khác phải duyệt. Nếu {cashier} còn đăng nhập được, hãy để họ đóng ca. Nếu không có người duyệt nào khác, chủ công ty có thể thêm người duyệt ở trang “Mã đăng nhập”, hoặc tắt yêu cầu người duyệt thứ hai trong Cài đặt, trước hoặc sau khi đóng ca.',
    'till.close.ownerCountsSelf':
      'Đây là ca của thu ngân {cashier}. Nếu bạn kiểm đếm và đóng ca, bạn được ghi cùng {cashier} là người lập yêu cầu. Bạn vẫn có thể duyệt; khi đó việc này được ghi là bạn tự duyệt việc của mình.',
    'till.close.ownerCountsUnknown':
      'Đây là ca của thu ngân {cashier}. Nếu bạn kiểm đếm và đóng ca, bạn được ghi cùng {cashier} là người lập yêu cầu. Nếu công ty yêu cầu người duyệt thứ hai, bạn sẽ không được duyệt.',
    'till.close.whoApproves':
      'Đóng ca sẽ yêu cầu một lần phê duyệt cho cả ca. Bất kỳ ai ở màn hình này đều có thể phê duyệt; nếu công ty yêu cầu người phê duyệt thứ hai, người khác phải phê duyệt.',
    'till.close.send': 'Đóng ca và yêu cầu phê duyệt',
    'till.close.confirmTitle': 'Đóng ca {session}?',
    'till.close.confirmBody':
      'Ca kết thúc ngay: lượt bán sau đó thuộc ca tiếp theo. Pacioli lập bản nháp bút toán đóng ca và yêu cầu một lần phê duyệt cho các bản nháp của ca.',
    'till.close.confirmSend': 'Đóng ca',
    'till.section.title': 'Ca bán hàng',
    'till.section.preview': 'Xem trước: nội dung phê duyệt sẽ hiển thị',
    'till.section.previewHelp':
      'Được tính lúc này từ các bản nháp của ca. Phê duyệt hiển thị nội dung được lưu khi yêu cầu.',
    'till.section.fromSnapshots':
      'Được tính từ các chứng từ đã lưu và số đếm đã ký, không phải từ màn hình quầy.',
    'till.section.who': 'Ca {session} · {till} · thu ngân {cashier}',
    'till.section.when': '{from} – {to}',
    'till.section.over': 'Thừa tiền mặt {amount}',
    'till.section.short': 'Thiếu tiền mặt {amount}',
    'till.section.pointsReturn':
      'Đã hoàn {paid} cho {sale}, giao dịch thanh toán bằng điểm thưởng; {over} là hoàn thừa. Phiếu trả hàng {invoice} không thể ghi sổ và đã bị hủy bỏ, nên tiền mặt bị thiếu {cash}.',
    'till.section.pointsReturnNotCash':
      'Đã hoàn {paid} cho {sale}, giao dịch thanh toán bằng điểm thưởng; {over} là hoàn thừa. Phiếu trả hàng {invoice} không thể ghi sổ và đã bị hủy bỏ.',
    'till.section.overReturn':
      'Đã hoàn {paid} cho hàng của {sale}; {over} là hoàn thừa. Phiếu trả hàng {invoice} không thể ghi sổ và đã bị hủy bỏ, nên tiền mặt bị thiếu {cash}.',
    'till.section.overReturnNotCash':
      'Đã hoàn {paid} cho hàng của {sale}; {over} là hoàn thừa. Phiếu trả hàng {invoice} không thể ghi sổ và đã bị hủy bỏ.',
    'till.section.pointsReturnCounted':
      'Các số liệu này vẫn tính cả {invoice}, phiếu trả hàng của {sale} không thể ghi sổ và đã bị hủy bỏ, nên không còn đúng nữa. Đã hoàn {paid}, trong đó {over} là hoàn thừa.',
    'till.section.even': 'Số tiền mặt đếm được bằng số dự kiến.',
    'till.section.sales': 'Bán hàng',
    'till.section.salesCount.other': '{count} lượt bán',
    'till.section.returns': 'Hàng trả lại',
    'till.section.returnsCount.other': '{count} lượt trả lại',
    'till.section.discounts': 'Chiết khấu',
    'till.section.taxes': 'Thuế',
    'till.section.loyalty': 'Điểm thưởng đã dùng',
    'till.section.loyaltyValue': '{points} · {amount}',
    'till.points.other': '{n} điểm',
    'till.section.byMethod': 'Theo phương thức thanh toán',
    'till.section.cash': 'Tiền mặt',
    'till.section.opening': 'Số đếm đầu ca',
    'till.section.cashTaken': 'Tiền mặt đã thu',
    'till.section.cashRefunded': 'Tiền mặt đã hoàn',
    'till.section.expected': 'Dự kiến trong ngăn kéo',
    'till.section.closing': 'Số đếm cuối ca',
    'till.section.difference': 'Chênh lệch (đếm được − dự kiến)',
    'till.section.entryOver':
      'Bút toán đóng ca ghi khoản thừa {amount} vào {account}.',
    'till.section.entryShort':
      'Bút toán đóng ca ghi khoản thiếu {amount} vào {account}.',
    'till.section.cashOut': 'Rút {amount} về {account}.',
    'till.section.counts': 'Số đếm theo mệnh giá',
    'till.problem.title':
      'Phần quầy này không khớp số. Đừng phê duyệt; hãy yêu cầu kiểm tra lại ca.',
    'till.problem.openingCount':
      'Các mệnh giá của số đếm đầu ca không cộng ra tổng của nó.',
    'till.problem.closingCount':
      'Các mệnh giá của số đếm cuối ca không cộng ra tổng của nó.',
    'till.problem.expected':
      'Tiền mặt dự kiến không bằng số đếm đầu ca cộng tiền mặt đã thu trừ tiền mặt đã hoàn.',
    'till.problem.difference':
      'Chênh lệch không bằng số đếm cuối ca trừ tiền mặt dự kiến.',
    'till.problem.overShort':
      'Khoản thừa hoặc thiếu trong bút toán đóng ca không bằng chênh lệch.',
    'till.status.open': 'Đang mở',
    'till.status.closingRequested': 'Chờ phê duyệt',
    'till.status.approved': 'Đã phê duyệt',
    'till.status.posted': 'Đã ghi sổ',
    'till.status.rejected': 'Bị từ chối',
    'till.sessions.title': 'Các ca bán hàng',
    'till.sessions.intro':
      'Mỗi ca từ lúc mở đến lúc đóng, phê duyệt của ca, và sau khi ghi sổ thì sổ có khớp với nội dung đã phê duyệt hay không.',
    'till.sessions.intro.owner': 'Mỗi ca từ lúc mở đến lúc đóng, phê duyệt của ca, và số đã ghi vào sổ của bạn có khớp với số đã phê duyệt hay không.',
    'till.sessions.status': 'Trạng thái',
    'till.sessions.all': 'Tất cả',
    'till.sessions.none': 'Chưa có ca bán hàng nào.',
    'till.sessions.count.other': '{count} ca',
    'till.sessions.noneFiltered': 'Không có ca nào ở trạng thái này',
    'till.session.title': 'Ca bán hàng {session}',
    'till.tie.notYet': 'Chưa ghi sổ',
    'till.tie.ties': 'Khớp',
    'till.tie.differs': 'Lệch',
    'till.tie.tiesLong':
      'Sổ khớp với nội dung đã phê duyệt cho ca này, đến từng đơn vị nhỏ nhất.',
    'till.tie.differsLong':
      'Sổ không khớp với nội dung đã phê duyệt cho ca này.',
    'till.tie.differsHelp':
      'Từng khoản chênh lệch được liệt kê bên dưới. Thường do một bút toán ghi tay vào tài khoản của quầy sau ca.',
    'till.tie.notYetLong':
      'Sổ được đối chiếu với ca khi lô phê duyệt của ca đã ghi sổ.',
    'till.tie.what': 'Khoản mục',
    'till.tie.approved': 'Đã phê duyệt',
    'till.tie.ledger': 'Trên sổ',
    'till.tie.difference': 'Chênh lệch',
    'till.tie.row.sales': 'Hóa đơn bán hàng',
    'till.tie.row.returns': 'Hàng trả lại',
    'till.tie.row.method': '{method} ({account})',
    'till.tie.row.cashAccount': 'Tài khoản tiền mặt của quầy {account}',
    // r29: the core's shapes (master 87daa889).
    'till.tie.row.overShort': 'Thừa/thiếu tiền mặt {account}',
    'till.tie.row.cashOut': 'Tiền mặt chuyển ra {account}',
    'till.tie.row.tax': 'Thuế {account}',
    'till.return.pointsSale':
      '{invoice} được thanh toán một phần hoặc toàn bộ bằng điểm thưởng. Pacioli tính số tiền trả lại và số điểm hoàn cho khách: hãy kiểm tra trước khi đưa bất cứ thứ gì.',
    'till.return.check':
      'Kiểm tra số tiền trả lại',
    'till.return.figures':
      'Trả lại {amount} ({method}), và hoàn {points}.',
    'till.return.figuresNothing':
      'Không trả tiền, và hoàn {points}.',
    'till.return.figuresCredited':
      '{amount} trong số đó được trừ vào số khách còn nợ.',
    'till.return.figuresChanged':
      'Số liệu đã thay đổi so với lúc hiển thị. Chưa ghi nhận gì: hãy kiểm tra số mới, rồi ghi nhận hàng trả lại lần nữa.',
    'till.return.confirm':
      'Ghi nhận hàng trả lại theo số này',
    'till.refusal.RETURN_POINTS_SALE_TWICE':
      'Một ca bán hàng đã có một phiếu trả hàng chưa ghi sổ của giao dịch đó, vốn được thanh toán bằng điểm thưởng. Chưa ghi nhận gì: đừng hoàn tiền. Hãy trả phần còn lại khi ca đó đã ghi sổ.',
    'till.return.pointsInOtherSession':
      '{invoice} được thanh toán bằng điểm thưởng, và ca {session} có một phiếu trả hàng của hóa đơn đó ({earlier}) chưa ghi sổ. Hãy trả phần còn lại ở đây khi ca đó đã ghi sổ.',
    'till.refusal.RETURN_PREVIEW_NEEDED':
      'Hãy kiểm tra số tiền trả lại trước. Chưa ghi nhận gì: đừng hoàn tiền vội.',
    'till.refusal.RETURN_PREVIEW_CHANGED':
      'Số liệu của phiếu trả hàng đã thay đổi so với lúc hiển thị. Chưa ghi nhận gì: đừng hoàn tiền vội, hãy kiểm tra số mới, rồi ghi nhận lại.',
    'till.receipt.loyaltyBack':
      'Điểm thưởng hoàn lại ({points})',
    'till.receipt.loyaltyWorth':
      'Điểm thưởng ({points}, trị giá {worth} gồm thuế)',
    'till.receipt.loyaltyBackWorth':
      'Điểm thưởng hoàn lại ({points}, trị giá {worth} gồm thuế)',
    'till.section.loyaltyBack':
      'Điểm thưởng hoàn lại',
    'till.tie.row.loyalty':
      'Điểm thưởng {account}',
    'till.tie.row.loyaltyPoints':
      'Điểm thưởng (số điểm)',
    'till.session.closedBy': '{name} đã kiểm đếm và đóng ca, {at}.',
    'till.session.cashAccount': 'Tài khoản tiền mặt: {account}.',
    'till.session.superseded':
      'Lô {batch} đã được thay bằng một yêu cầu mới hơn và không thể duyệt nữa. Lô cần duyệt:',
    'till.session.asked': 'Đã xin duyệt lại:',
    'till.session.requestAgain': 'Xin duyệt lại',
    'till.session.asksAgain':
      '{name} đã đóng ca này. Nếu bạn yêu cầu phê duyệt lại, cả bạn và {name} đều được ghi là người lập yêu cầu.',
    'till.session.counted':
      '{name} đã kiểm đếm tiền mặt của ca do thu ngân {cashier} bán. {name}, {cashier} và người duyệt yêu cầu lại đều được ghi là người lập yêu cầu.',
    'till.session.asksAgainSecond':
      'Công ty này yêu cầu người duyệt thứ hai, nên cả hai đều không được duyệt: phải là người thứ ba. Nếu {name} yêu cầu thay bạn thì bạn có thể duyệt.',
    'batch.secondNow':
      '{name} đã lập yêu cầu này và tự duyệt, còn công ty nay yêu cầu người duyệt thứ hai. Vì vậy không thể ghi sổ lô này.',
    'batch.secondNowStep':
      'Nếu có người duyệt khác, hãy xin duyệt lại ở trang của ca. Sau đó người đó duyệt yêu cầu mới.',
    'batch.secondNowAlone':
      'Nếu không có người duyệt nào khác, khoan xin duyệt lại. {rest}',
    'batch.secondNowOff':
      'Chủ công ty có thể thêm người duyệt ở trang “Mã đăng nhập”, hoặc tắt yêu cầu người duyệt thứ hai trong Cài đặt: khi tắt, lô này ghi sổ được như hiện tại. Khi đã có yêu cầu mới thay thế, lô này không bao giờ ghi sổ được nữa.',
    'batch.secondNowHeld':
      'Lô này còn có một phiếu trả hàng không ghi sổ được. Chủ công ty có thể tắt yêu cầu người duyệt thứ hai trong Cài đặt, ghi sổ lô này đến phiếu trả hàng đó, rồi bỏ phiếu đó.',
    'till.session.secondNow':
      '{name} đã lập yêu cầu của ca này và tự duyệt, còn công ty nay yêu cầu người duyệt thứ hai. Vì vậy không thể ghi sổ. Nếu có người duyệt khác, hãy xin duyệt lại, rồi người đó duyệt yêu cầu mới. Yêu cầu cũ được để sang một bên.',
    'batch.requestedAt':
      'Yêu cầu lúc {at}',
    'own.refused.secondCashiers':
      'Công ty này yêu cầu người duyệt thứ hai, và bạn đã kiểm đếm hoặc xin duyệt ca này: người khác phải duyệt. Chưa có gì được duyệt hoặc ghi sổ.',
    'own.note.bothWayOutAsked':
      'Hãy từ chối lô này trước. Sau đó {name} (tại quầy) hoặc {counted} xin duyệt lại trên trang của ca, rồi bạn có thể duyệt lô đó.',
    'own.note.bothWayOutCounted':
      'Hãy từ chối lô này trước. Sau đó {name} (tại quầy) hoặc bạn xin duyệt lại trên trang của ca, rồi {second} có thể duyệt lô đó.',
    'till.session.cantYou':
      'Công ty này yêu cầu người duyệt thứ hai, nên bạn không được duyệt: người duyệt khác phải duyệt.',
    'till.session.cantBoth':
      'Công ty này yêu cầu người duyệt thứ hai: nếu bạn xin duyệt, cả bạn và {name} đều không được duyệt.',
    'till.session.wayEither':
      'Hãy để {cashier} (tại quầy) hoặc {name} xin duyệt thay bạn. Khi đó bạn có thể duyệt.',
    'till.session.wayCounter':
      'Hãy để {name} xin duyệt thay bạn. Khi đó bạn có thể duyệt.',
    'till.session.wayCashier':
      'Hãy để {cashier} đăng nhập tại quầy và xin duyệt thay bạn. Khi đó bạn có thể duyệt.',
    'till.session.wayRejectFirst':
      'Để tự duyệt, trước hết hãy từ chối yêu cầu đang chờ. Sau đó {cashier} có thể đăng nhập tại quầy và xin duyệt, rồi bạn có thể duyệt yêu cầu đó.',
    'till.session.wayAskThenReject':
      'Để tự duyệt, hãy xin duyệt rồi từ chối yêu cầu mới. Sau đó {cashier} có thể đăng nhập tại quầy và xin duyệt, rồi bạn có thể duyệt yêu cầu đó.',
    'till.session.wayStuck':
      'Nếu {cashier} vẫn đăng nhập được tại quầy, bạn có thể tự duyệt: hãy xin duyệt rồi từ chối yêu cầu mới. Sau đó {cashier} xin duyệt tại quầy và bạn có thể duyệt yêu cầu đó.',
    'till.session.secondNowAlone':
      'Nếu không có người duyệt nào khác và {cashier} không đăng nhập được, khoan xin duyệt lại. {rest}',
    'till.session.wayLast':
      'Nếu không được, chủ công ty có thể thêm người duyệt ở trang “Mã đăng nhập”, hoặc tắt yêu cầu này trong Cài đặt.',
    'till.session.wayNone':
      'Nếu không có ai, chủ công ty có thể thêm người duyệt ở trang “Mã đăng nhập”, hoặc tắt yêu cầu này trong Cài đặt.',
    'till.session.rejectedBy':
      '{name} đã từ chối yêu cầu này. Hãy hỏi {name} lý do trước khi xin duyệt lại. Yêu cầu mới lấy các bản nháp của ca như hiện tại.',
    'till.session.needsNew':
      'Không thể ghi sổ lô của ca này như hiện tại, nên cần có người xin duyệt lại.',
    'till.session.againHelp':
      'Lô của ca này không thể ghi sổ như hiện tại (đã thay đổi, bị từ chối, hoặc được duyệt bằng mã người duyệt trước đây). Hãy xin duyệt lại: lô mới lấy các bản nháp của ca như hiện tại, lô cũ được gác lại.',
    // #21 r33: the till routes (master b4224dc3).
    // r44: the core's default payment methods and unit, in words.
    'till.method.Cash': 'Tiền mặt',
    'till.method.Bank': 'Ngân hàng',
    'till.method.Transfer': 'Chuyển khoản',
    'till.method.Card': 'Thẻ',
    'till.unit.Unit': 'cái',
    'till.mainTill': 'Quầy chính',
    'till.doneReturn': 'Đã ghi nhận hàng trả lại {invoice}. Đã hoàn: {refund}.',
    'till.doneReturnCredited':
      '{amount} được trừ vào số hóa đơn gốc còn nợ, nên phần này không hoàn tiền.',
    'till.print.save': 'Lưu PDF biên nhận',
    'till.print.failed':
      'Không in được biên nhận ({message}). Giao dịch đã được ghi nhận: hãy lưu PDF và in từ đó.',
    'till.print.noLink': 'Kết quả giao dịch không có liên kết biên nhận.',
    'till.receipt.sessionOnly': 'ca {session}',
    'till.receipt.coupon': 'Mã giảm giá {code}',
    'till.close.warnings': 'Kiểm tra trước khi đóng ca:',
    // Issue 120 SG6b-1: a GST-registered Singapore company’s till receipt, and
    // the till close’s items sold with no GST code (IRAS’s terms stay
    // English).
    'till.receipt.gstRegNo': 'GST Reg. No.: {number}',
    'till.receipt.uen': 'UEN: {uen}',
    'till.receipt.priceIncludesGst': 'Price Payable includes GST',
    'till.receipt.gstAlone': 'GST {rate}%',
    'till.receipt.gstWithBase': 'GST {rate}% trên {base}',
    'till.receipt.markRated': '{rate}% {code}',
    'till.receipt.markExempt': 'Miễn thuế {code}',
    'till.receipt.markOutOfScope': 'Ngoài phạm vi {code}',
    'till.receipt.markCustomerAccounting': 'Bên mua kê khai {code}',
    'till.receipt.markNone': 'chưa có mã GST',
    'till.close.sgUncoded.title':
      'Đã bán trong ca này mà chưa có mã GST (số lần bán):',
    'till.close.sgUncoded.item': '{item}: {count}',
    'till.close.sgUncoded.wayOut':
      'Biên nhận của các lần bán này không ghi giá đã gồm GST, và tờ khai GST F5 không tính các lần bán này vào ô 1 đến 5. Hãy nhờ agent gán mã GST cho từng mặt hàng; các lần bán sau sẽ dùng mã đó.',
    'till.close.sgCustomerAccounting.title':
      'Đã bán trong ca này theo cơ chế bên mua kê khai, SRCA-S (số lần bán):',
    'till.close.sgCustomerAccounting.wayOutOption':
      'Cơ chế bên mua kê khai chỉ áp dụng khi khách hàng đã đăng ký GST và giá trị bán trên 10.000 SGD (trừ khi bạn chọn áp dụng cho khách hàng đó bất kể giá trị theo phương án IRAS cho phép, có thỏa thuận bằng văn bản được hai bên cùng thông báo cho Comptroller of GST của IRAS và đáp ứng các điều kiện hằng năm), nên một lần bán tại quầy theo SRCA-S gần như luôn là do gán sai mã: chưa thu GST. Hãy nhờ agent kiểm tra mã GST của từng mặt hàng, và hỏi kế toán về các lần bán này.',
    'till.close.nothing':
      'Ca này không bán gì: đóng ca không cần phê duyệt và không ghi sổ gì.',
    'till.close.nothingCounted': 'Đã đếm: {amount}.',
    'till.close.sendEmpty': 'Đóng ca',
    'till.close.confirmBodyEmpty':
      'Ca kết thúc ngay: giao dịch sau đó thuộc ca tiếp theo. Ca không bán gì và tiền đếm khớp, nên không có gì để phê duyệt hay ghi sổ; số đếm được lưu lại.',
    'till.close.closedEmpty':
      'Ca {session} đã đóng. Ca không bán gì và tiền đếm ({amount}) khớp, nên không có gì để phê duyệt hay ghi sổ.',
    'till.close.toSession': 'Xem ca',
    'till.session.closedLeft':
      'Đã đóng: không còn gì để phê duyệt hay ghi sổ, và tiền đếm ({amount}) khớp.',
    'till.session.nothingLeft':
      'Không còn gì để phê duyệt hay ghi sổ, và tiền đếm khớp. Bạn có thể hoàn tất ca ngay.',
    'till.session.finish': 'Hoàn tất ca',
    'till.session.closedEmpty':
      'Đã đóng, không có gì để phê duyệt hay ghi sổ: ca không bán gì và tiền đếm ({amount}) khớp.',
    'till.status.closed': 'Đã đóng (không ghi sổ)',
    'till.refusal.detail': 'Pacioli: {message}',
    'till.refusal.ACCOUNT_DISABLED':
      'Một chứng từ của ca, hoặc khoản rút tiền, ghi vào tài khoản đã ngừng sử dụng. Chưa có gì được ghi nhận: hãy đóng ca lại với tài khoản khác, hoặc đề nghị mở lại tài khoản đó.',
    'till.refusal.BATCH_APPROVED':
      'Lô của ca này đã được phê duyệt và sẽ ghi sổ như hiện tại: không thể thay đổi gì trong ca nữa.',
    'till.refusal.CASH_TENDERED_NOT_CASH':
      'Tiền khách đưa chỉ đi kèm thanh toán tiền mặt, mà giao dịch này không có. Hãy thu bằng tiền mặt, hoặc bỏ trống tiền khách đưa.',
    'till.refusal.CASH_TENDERED_SHORT':
      'Tiền khách đưa ít hơn phần trả bằng tiền mặt. Hãy đếm lại.',
    'till.refusal.CASH_OUT_RECORDED':
      'Khi đếm ca này đã có tiền mặt được rút ra. Hãy yêu cầu lại kèm khoản rút đó.',
    'till.refusal.COUNT_RECORDED':
      'Ca này đã được đếm với một số đếm khác. Số đếm đã ghi được giữ nguyên: hãy yêu cầu lại với số đếm đó.',
    'till.refusal.DIFFERENCE_CHANGED':
      'Chênh lệch đã thay đổi kể từ lúc kiểm tra (có giao dịch hoặc hàng trả lại mới được ghi). Hãy kiểm tra lại số đếm rồi đóng ca.',
    'till.refusal.DRAFT_TOTAL_CHANGED':
      'Tổng tiền của một bản nháp trong ca đã thay đổi sau khi lưu và thanh toán, nên khoản thanh toán không còn khớp. Hãy hủy bản nháp đó và ghi lại, rồi đóng ca. Chưa có gì được ghi sổ.',
    'till.refusal.draftTotalChangedPoints':
      'Lượt bán này đã dùng điểm thưởng, nay có thể có giá trị khác: hãy ghi lại với số điểm hoặc số tiền cần trả hôm nay. Hoặc, nếu giá trị của điểm đã bị đổi, hãy đặt lại như cũ, và ca sẽ ghi sổ như hiện có.',
    'till.refusal.draftTotalChangedRefund':
      'Phiếu hoàn tiền {document} được lưu với số {saved} nhưng nay tính ra {now}, nên số {paid} đã chi không còn khớp. Hãy hủy phiếu hoàn tiền nháp và ghi lại, rồi đóng ca. Chưa có gì được ghi sổ.',
    'till.refusal.draftTotalChangedRefundCounted':
      'Phiếu hoàn tiền {document} được lưu với số {saved} nhưng nay tính ra {now}, nên số {paid} đã chi không còn khớp. Ca này đã kiểm đếm: hãy từ chối lô của ca, hủy phiếu hoàn tiền, đóng ca lại, rồi ghi lại phiếu ở ca sau. Chưa có gì được ghi sổ.',
    'till.refusal.draftTotalChangedSale':
      'Hóa đơn bán {document} được lưu với số {saved} nhưng nay tính ra {now}, nên số {paid} đã thu không còn khớp. Hãy hủy hóa đơn nháp và ghi lại, rồi đóng ca. Chưa có gì được ghi sổ.',
    'till.refusal.draftTotalChangedSaleCounted':
      'Hóa đơn bán {document} được lưu với số {saved} nhưng nay tính ra {now}, nên số {paid} đã thu không còn khớp. Ca này đã kiểm đếm: hãy từ chối lô của ca, hủy bỏ lượt bán, đóng ca lại, rồi ghi lại lượt bán ở ca sau. Chưa có gì được ghi sổ.',
    'till.refusal.HUMAN_ONLY':
      'Lô của ca bán hàng do người quyết định, không bao giờ do Delegate.',
    'till.refusal.IDEMPOTENCY_CONFLICT':
      'Khóa của yêu cầu này đã được dùng cho một yêu cầu khác. Chưa ghi nhận gì: hãy gửi lại.',
    'till.refusal.IDEMPOTENCY_IN_PROGRESS':
      'Yêu cầu giống hệt đang được ghi nhận. Đợi một chút rồi thử lại.',
    'till.refusal.OVER_SHORT_MISMATCH':
      'Khoản thừa hoặc thiếu của bút toán đóng ca không khớp chênh lệch tiền đếm. Hãy đóng ca lại để lập lại bút toán.',
    'till.refusal.PAYMENT_MISMATCH':
      'Tổng các khoản thanh toán không bằng tổng tiền. Chưa ghi nhận gì.',
    'till.refusal.PAYMENT_REFUSED':
      'Một khoản thanh toán của ca sẽ khiến lô bị dừng khi ghi sổ (nó đã bị sửa ngoài quầy). Hãy sửa hoặc hủy bỏ giao dịch đó rồi đóng ca lại.',
    'till.refusal.PRICE_CHANGED':
      'Tổng tiền đã thay đổi so với lúc báo cho khách. Chưa ghi nhận gì: hãy báo tổng mới cho khách.',
    'till.refusal.RETURN_EXCEEDS_SOLD':
      'Số lượng trả lại vượt quá số còn được trả của giao dịch đó. Chưa ghi nhận gì.',
    'till.refusal.RETURN_OVER_SALE':
      'Đừng hoàn tiền vội: chưa ghi nhận gì. Không thể trả riêng các món này, vì như vậy sẽ hoàn nhiều hơn số còn lại của giao dịch. Hãy trả hết phần còn lại trong một phiếu trả hàng.',
    'till.refusal.returnOverEarlier':
      'Đừng hoàn tiền vội: chưa ghi nhận gì. Hãy trả hết phần còn lại của {sale} trong một phiếu trả hàng: phiếu đó hoàn {most}, đúng số còn lại của giao dịch. {earlier}, phiếu trả hàng trước, đã hoàn {gave} cho hàng chỉ có giá {paid}.',
    'till.refusal.returnOverAll':
      'Đừng hoàn tiền vội, và hãy gọi chủ cửa hàng: chưa ghi nhận gì. Đây là toàn bộ hàng còn lại của {sale}, nhưng sẽ hoàn nhiều hơn số {most} còn lại của giao dịch. Không thể trả hàng này tại quầy.',
    'till.refusal.returnOverAllOwner':
      'Đừng hoàn tiền vội: chưa ghi nhận gì. Đây là toàn bộ hàng còn lại của {sale}, nhưng sẽ hoàn nhiều hơn số {most} còn lại của giao dịch. Không thể trả hàng này tại quầy: hãy hỏi kế toán cách ghi sổ.',
    'till.refusal.returnOverNone':
      'Đừng hoàn tiền: chưa ghi nhận gì. Các phiếu trả hàng trước của {sale} đã hoàn hết số tiền của giao dịch, nên phần hàng còn lại không còn gì để hoàn.',
    'till.refusal.RETURN_REDEEMED_POINTS':
      'Giao dịch đó chưa thể trả lại trong Pacioli vì đã được thanh toán bằng điểm thưởng. Chưa ghi nhận gì: đừng hoàn tiền, và hãy hỏi chủ cửa hàng.',
    'till.refusal.returnRedeemedPointsOwner':
      'Giao dịch đó chưa thể trả lại trong Pacioli vì đã được thanh toán bằng điểm thưởng. Chưa ghi nhận gì: đừng hoàn tiền.',
    'till.refusal.SESSION_HOLDS_TAX_SALE':
      'Ca này có một giao dịch bán dùng thuế mua vào, không thể ghi sổ. Trang của ca cho biết giao dịch nào và cần làm gì.',
    'till.refusal.SESSION_HOLDS_POINTS_RETURN':
      'Ca này có phiếu trả hàng của một giao dịch đã thanh toán bằng điểm thưởng, Pacioli chưa thể ghi sổ. Hãy mở trang của ca để xem cần làm gì. Chưa có gì được ghi sổ.',
    'till.refusal.RETURN_SOURCE_NOT_POSTED':
      'Giao dịch đó chưa ghi sổ nên chưa thể trả lại. Giao dịch của ca này thì hủy bỏ thay vì trả lại.',
    'till.refusal.SESSION_DOCUMENTS':
      'Một số chứng từ của ca không thể đưa vào lô như hiện tại. Hãy xem các giao dịch của ca.',
    'till.refusal.SUPERSEDED':
      'Lô này đã được thay bằng một yêu cầu mới hơn: hãy quyết định lô đó.',
    'till.refusal.SESSION_NOT_OPEN':
      'Ca này đã ghi số kiểm đếm cuối ca: không thể thêm chứng từ nào nữa.',
    'till.refusal.CASH_ACCOUNT_IS_GROUP':
      'Tài khoản tiền mặt của quầy (thiết lập bán hàng tại quầy) là tài khoản tổng hợp: hãy trỏ nó tới một tài khoản con trước.',
    'till.refusal.CASHIER_REQUIRED':
      'Ca bán hàng cần tên thu ngân: hãy đăng nhập bằng tên của bạn.',
    'till.refusal.CASH_ACCOUNT_MISSING':
      'Chưa đặt tài khoản tiền mặt của quầy và công ty không có tài khoản tiền mặt: hãy đặt trong thiết lập bán hàng tại quầy trước.',
    'till.refusal.INVALID_CASH_OUT':
      'Chỉ được chuyển tiền mặt ra một tài khoản (không phải tài khoản tổng hợp) khác tài khoản tiền mặt của quầy.',
    'till.refusal.INVALID_COUNT': 'Mỗi số đếm phải là số nguyên từ 0 trở lên.',
    'till.refusal.IN_APPROVAL':
      'Giao dịch bán này đang nằm trong một yêu cầu duyệt, nên không thể hủy lúc này.',
    'till.refusal.NOT_IN_SESSION':
      'Hóa đơn đó không phải giao dịch bán của ca này.',
    'till.refusal.OVER_SHORT_ACCOUNT_MISSING':
      'Số đếm bị thừa hoặc thiếu, và thiết lập bán hàng tại quầy chưa có tài khoản cho khoản này: hãy đặt tài khoản thừa và thiếu trước khi đóng ca.',
    'till.refusal.PAYMENT_SHARED':
      'Một khoản thanh toán của giao dịch này cũng trả cho hóa đơn khác, nên không thể hủy riêng giao dịch này.',
    'till.refusal.SALE_POSTED':
      'Giao dịch bán này đã ghi sổ: hãy làm trả hàng thay vì hủy.',
    'till.refusal.TILL_NOT_FOUND': 'Quầy đó không tồn tại.',
    'till.refusal.TILL_CUSTOMER_ACCOUNTING':
      'Hàng thuộc diện bên mua kê khai (SRCA-S) cần Tax Invoice ghi mã số đăng ký GST của khách hàng, mà biên nhận tại quầy không phải là Tax Invoice. Chưa ghi nhận gì: hãy bán hàng này bằng hóa đơn bán hàng hoặc, khi trả hàng, lập hóa đơn điều chỉnh giảm cho hóa đơn gốc.',
    'till.refusal.customerAccountingItems':
      'Thuộc diện bên mua kê khai (SRCA-S): {items}. Hàng này cần Tax Invoice ghi mã số đăng ký GST của khách hàng, mà biên nhận tại quầy không phải là Tax Invoice. Chưa ghi nhận gì: hãy bán hàng này bằng hóa đơn bán hàng hoặc, khi trả hàng, lập hóa đơn điều chỉnh giảm cho hóa đơn gốc.',
    'till.refusal.TILL_ITEM_TAX_SIDE':
      'Chưa thể bán: {items}. Thuế của mặt hàng này là loại dùng cho mua vào. Chưa ghi nhận gì. Bạn có thể bán các mặt hàng còn lại. Hãy nhờ chủ sửa thuế của mặt hàng.',
    'till.refusal.itemTaxSideOwner':
      'Chưa thể bán: {items}. Thuế của mặt hàng này là loại dùng cho mua vào. Chưa ghi nhận gì. Hãy nhờ agent của bạn sửa thuế của mặt hàng (update_item): {fixes}. Có thể bán các mặt hàng còn lại.',
    'till.refusal.itemTaxSideFix': '{item}: {takes} thay cho {tax}',
    'till.refusal.itemTaxSideFixNone':
      '{item}: một mẫu thuế bán ra thay cho {tax}',
    'till.refusal.itemQuoted': '“{item}”',
    'till.refusal.CUSTOMER_REQUIRED':
      'Hãy chọn khách hàng. Nếu quầy này cần khách hàng mặc định, hãy nhờ chủ đặt.',
    'till.refusal.CUSTOMER_REQUIRED_OWNER':
      'Hãy chọn khách hàng. Agent của bạn có thể đặt khách hàng mặc định cho quầy này bằng set_till_settings.',
    'till.refusal.CUSTOMER_UNKNOWN':
      'Không có khách hàng nào tên “{name}”. Hãy kiểm tra lại tên, hoặc nhờ chủ thêm khách hàng này.',
    'till.refusal.CUSTOMER_UNKNOWN_OWNER':
      'Không có khách hàng nào tên “{name}”. Hãy kiểm tra lại tên; agent của bạn thêm khách hàng bằng create_party.',
    'till.refusal.CUSTOMER_NO_RECEIVABLE':
      '“{name}” chưa có tài khoản phải thu, nên quầy chưa bán cho khách hàng này được. Hãy nhờ chủ đặt tài khoản, hoặc chọn khách hàng khác.',
    'till.refusal.CUSTOMER_NO_RECEIVABLE_OWNER':
      '“{name}” chưa có tài khoản phải thu, nên quầy chưa bán cho khách hàng này được. Agent của bạn đặt tài khoản bằng update_party_account; hoặc chọn khách hàng khác.',
    'till.refusal.SESSION_LOCKED':
      'Ca này đã kiểm đếm để đóng ca: không thể hủy giao dịch bán lúc này.',
    'till.refusal.SESSION_NOT_COUNTED':
      'Ca vẫn đang mở: hãy kiểm đếm tiền để đóng ca trước.',
    'till.refusal.SESSION_NOT_FOUND': 'Ca bán hàng đó không tồn tại.',
    'till.refusal.SESSION_POSTED':
      'Ca này đã ghi sổ: bút toán đóng ca đã vào sổ.',
    'batch.superseded':
      'Một yêu cầu mới hơn đã thay lô này, nên không thể duyệt nữa. Hãy duyệt lô mới:',
    // #43: budgets against actuals (read-only; lib/budgets.ts).
    'nav.budgets': 'Ngân sách',
    'budgets.title': 'Ngân sách',
    'budgets.intro':
      'Từng ngân sách so với sổ sách, theo tài khoản và tháng. Agent lập bản nháp ngân sách (set_budget); một người duyệt để ngân sách thành chính thức trong mục Phê duyệt. Trang này chỉ hiển thị, không thay đổi gì.',
    'budgets.none': 'Chưa có ngân sách. Agent lập ngân sách bằng set_budget.',
    'budgets.listTitle': 'Ngân sách theo năm tài chính',
    'budgets.year': 'Năm tài chính {range}',
    'budgets.accounts.other': '{count} tài khoản',
    'budgets.lines.other': '{count} khoản theo tháng',
    'budgets.fromMonth': 'Từ tháng',
    'budgets.toMonth': 'Đến tháng',
    'budgets.figure': 'Mỗi tháng hiển thị',
    'budgets.figure.variance': 'Chênh lệch',
    'budgets.figure.actual': 'Thực tế',
    'budgets.figure.budget': 'Ngân sách',
    'budgets.runningLabel': 'Các tháng',
    'budgets.eachMonth': 'Từng tháng',
    'budgets.ytd': 'Lũy kế từ đầu năm',
    'budgets.help':
      'Thực tế là phát sinh trên sổ cái trong từng tháng, theo chiều của chính tài khoản (chi phí và tài sản: Nợ − Có; doanh thu, nợ phải trả và vốn chủ sở hữu: Có − Nợ). Chênh lệch = thực tế − ngân sách; tỷ lệ phần trăm tính trên ngân sách. Doanh thu cao hơn ngân sách và chi phí thấp hơn ngân sách là thuận lợi; doanh thu thấp hơn ngân sách và chi phí vượt ngân sách là bất lợi. Tài khoản tổng hợp là tổng các tài khoản con. Bút toán kết chuyển cuối năm không tính vào doanh thu và chi phí, như trong báo cáo kết quả kinh doanh. Lũy kế từ đầu năm tính từ tháng đầu tiên của ngân sách.',
    'budgets.balanceSheetNote':
      'Với tài khoản trên bảng cân đối kế toán (tài sản, nợ phải trả, vốn chủ sở hữu), thực tế là phát sinh thuần trong kỳ, không phải số dư. Các tài khoản này không được đánh dấu thuận lợi hay bất lợi: phát sinh trên chúng tự nó không tốt cũng không xấu.',
    'budgets.subtree': 'Chỉ {account} và các tài khoản con.',
    'budgets.allAccounts': 'Xem tất cả tài khoản',
    'budgets.noRows':
      'Không có ngân sách hay phát sinh nào trên các tài khoản này trong các tháng này.',
    'budgets.narrow':
      'Trên màn hình hẹp, mỗi tài khoản hiển thị số cộng của các tháng đã chọn. Chọn tối đa ba tháng để xem theo từng tháng.',
    'budgets.account': 'Tài khoản',
    'budgets.monthsEach': '{figure} theo tháng',
    'budgets.monthsYtd': '{figure} lũy kế từ đầu năm theo tháng',
    'budgets.total': 'Cộng {range}',
    'budgets.root.Income': 'Doanh thu',
    'budgets.root.Expense': 'Chi phí',
    'budgets.root.Asset': 'Tài sản',
    'budgets.root.Liability': 'Nợ phải trả',
    'budgets.root.Equity': 'Vốn chủ sở hữu',
    'budgets.ownRow': '(ghi trực tiếp vào tài khoản tổng hợp)',
    'budgets.notBudgeted': 'không có ngân sách',
    'budgets.disabled': 'Ngừng sử dụng',
    'budgets.onlyThis': 'Chỉ nhóm này',
    'budgets.over': 'vượt ngân sách',
    'budgets.under': 'thấp hơn ngân sách',
    'budgets.above': 'cao hơn ngân sách',
    'budgets.below': 'thấp hơn ngân sách',
    'budgets.favourable': 'thuận lợi',
    'budgets.unfavourable': 'bất lợi',
    'budgets.draft': 'Nháp',
    'budgets.setBefore': 'Lập trước khi có phê duyệt ngân sách',
    'budgets.officialSince': 'Chính thức từ {date} · do {name} phê duyệt',
    'budgets.revisionLabel': 'Bản sửa đổi',
    'budgets.requestPending': 'Đang chờ phê duyệt',
    'budgets.requestRejected': 'Bị từ chối: {reason}',
    'budgets.requestNone': 'Chưa yêu cầu phê duyệt',
    'budgets.requestLapsed': 'Yêu cầu đã hết hiệu lực',
    'budgets.baseGone': 'Bản này sửa đổi {name}, nay không còn chính thức',
    'budgets.replaced': 'Thay thế {name} ngày {date}',
    'budgets.seeFigures': 'Xem số liệu',
    'budgets.shownOfficial': 'Đang xem: {name}, ngân sách chính thức từ {date}, do {by} phê duyệt.',
    'budgets.shownSetBefore': 'Đang xem: {name}, lập trước khi có phê duyệt ngân sách.',
    'budgets.shownDraft': 'Đang xem: {name}, bản nháp, chưa chính thức.',
    'budgets.shownDraftRevises': 'Đang xem: {name}, bản nháp sửa đổi {base}, chưa chính thức.',
    'budgets.shownSuperseded': 'Đang xem: {name}, đã được thay bằng {by} ngày {date}.',
    'budgets.accountsChange.other': '{count} tài khoản thay đổi',
    'budgetApproval.badge': 'DUYỆT CHÍNH THỨC',
    'budgetApproval.year': 'Năm tài chính {range}',
    'budgetApproval.revises': 'Sửa đổi {name}: chính thức từ {date}, do {by} phê duyệt',
    'budgetApproval.revisesSetBefore': 'Sửa đổi {name}: lập trước khi có phê duyệt ngân sách',
    'budgetApproval.revisesWas':
      'Sửa đổi {name}: chính thức từ {date} đến {until}, do {by} phê duyệt',
    'budgetApproval.revisesSetBeforeReplaced':
      'Sửa đổi {name}: lập trước khi có phê duyệt ngân sách, được thay thế ngày {until}',
    'budgetApproval.consequenceRevision': 'Khi được phê duyệt, bản sửa đổi này trở thành ngân sách chính thức cho {year}; {base} được giữ lại, ở trạng thái đã thay thế. Không ghi sổ gì.',
    'budgetApproval.consequenceNew': 'Khi được phê duyệt, ngân sách này trở thành ngân sách chính thức cho {year}. Không ghi sổ gì.',
    'budgetApproval.beside.other':
      '{year} đã có {count} ngân sách chính thức: {names}. Ngân sách này sẽ chính thức song song, không thay thế.',
    'budgetApproval.seeRevision': 'Xem bản sửa đổi này so với thực tế',
    'budgetApproval.seeBudget': 'Xem ngân sách này so với thực tế',
    'budgetApproval.changesTitle': 'Thay đổi theo tài khoản (cả năm)',
    'budgetApproval.linesTitle': 'Theo tài khoản (cả năm)',
    'budgetApproval.colAccount': 'Tài khoản',
    'budgetApproval.colOfficial': 'Chính thức',
    'budgetApproval.colRevision': 'Bản sửa đổi',
    'budgetApproval.colDifference': 'Chênh lệch',
    'budgetApproval.colYear': 'Cả năm',
    'budgetApproval.colMonth': 'Tháng',
    'budgetApproval.moved': 'đổi tháng',
    'budgetApproval.dropped': 'bỏ',
    'budgetApproval.added': 'mới',
    'budgetApproval.monthsShow': 'Các tháng thay đổi',
    'budgetApproval.unchanged.other': '{count} tài khoản không đổi',
    'budgetApproval.totals': 'Thu nhập {income} · chi phí {expense} · lãi {net}',
    'budgetApproval.baseGone': 'Bản này sửa đổi {base}, nay không còn chính thức: {by} đã được duyệt chính thức thay thế. Không thể phê duyệt; hãy từ chối, rồi agent có thể loại bỏ bản nháp.',
    'budgetApproval.personOnly': 'Ngân sách do một người phê duyệt.',
    'budgetApproval.confirmRevision': 'Đưa {name} thành ngân sách chính thức cho {year}. {base} được giữ lại, ở trạng thái đã thay thế. {changes}.',
    'budgetApproval.confirmNew': 'Đưa {name} thành ngân sách chính thức cho {year}. {changes}.',
    'budgets.on': 'đúng ngân sách',
    'budgets.historyTitle': 'Các thay đổi của {budget}',
    'budgets.noHistory': 'Chưa ghi nhận thay đổi nào.',
    'budgets.added': 'Lập',
    'budgets.changed': 'Thay đổi',
    'budgets.by': 'bởi {agent}',
    'budgets.why': 'Lý do: {reason}',
    'budgets.changedDates': 'Năm đổi từ {before} sang {after}.',
    'budgets.changedDescription': 'Mô tả đã thay đổi.',
    'budgets.lineAdded': 'thêm, {after} cả năm',
    'budgets.lineRemoved': 'bỏ (trước là {before} cả năm)',
    'budgets.lineChanged': '{before} → {after} cả năm',
    'budgets.monthsChanged.other': '({count} tháng thay đổi)',
    'budgets.more.other': 'thêm {count} tài khoản',
    // #93: projects compared (lib/projectComparison.ts).
    'nav.projectComparison': 'So sánh dự án',
    'budgets.toProjects': 'So sánh các dự án (sự kiện) qua các năm',
    'budgets.onlyYear':
      'Chỉ các dòng và bút toán của {project} trong năm của ngân sách này. Toàn bộ sự kiện, kể cả tiền đặt cọc trả từ năm trước:',
    'budgets.compareProject': 'So sánh {project} qua các năm',
    'projects.title': 'So sánh dự án',
    'projects.intro':
      'Các dự án đặt cạnh nhau, ví dụ một sự kiện qua từng năm: với mỗi tài khoản, ngân sách, thực tế và tỷ lệ thực tế trên ngân sách của từng dự án, cùng mức thay đổi so với dự án trước đó. Agent lập ngân sách; trang này chỉ hiển thị, không thay đổi gì.',
    'projects.toBudgets': 'Quay lại Ngân sách',
    'projects.chosen': 'Các dự án cần so sánh, theo thứ tự',
    'projects.pick':
      'Chọn các dự án cần so sánh, cũ nhất trước. Mỗi dự án được so với dự án đứng trước nó.',
    'projects.earlier': 'Đưa {project} lên trước',
    'projects.later': 'Đưa {project} ra sau',
    'projects.remove': 'Bỏ {project}',
    'projects.add': 'Thêm dự án',
    'projects.addChoose': 'Chọn dự án…',
    'projects.none': 'Chưa có dự án nào. Dự án được lập trong mục',
    'projects.noneLink': 'Trung tâm chi phí và dự án',
    'projects.help':
      'Số liệu của một dự án tính cho cả dự án, bất kể ngày tháng: mọi bút toán đã ghi sổ gắn với dự án và mọi dòng ngân sách ghi tên dự án, ở bất kỳ năm tài chính nào. Vì vậy chi phí trả từ năm trước sự kiện vẫn tính cho sự kiện đó.',
    'projects.conflict':
      '{project} có dòng ngân sách trong {budgets}, cùng cho năm {year}, nên ngân sách sẽ bị tính hai lần. Hãy chọn một ngân sách cho mỗi năm bên dưới; các ngân sách khác luôn được tính.',
    'projects.overlap.two': '{project} có hai ngân sách cho năm {year}:',
    'projects.overlap.many': '{project} có {count} ngân sách cho năm {year}:',
    'projects.countThese': 'Tính các ngân sách này',
    'projects.counted': 'Ngân sách được tính ở phần trùng năm: {budgets}.',
    'projects.chooseAgain': 'Chọn lại',
    'projects.noRows': 'Các dự án này chưa có ngân sách hay số liệu nào.',
    'projects.frame': 'So sánh dự án theo tài khoản',
    'projects.percent': '% ngân sách',
    'projects.change': 'Thay đổi so với {previous}',
    'projects.changePercent': '% thay đổi',
    'projects.changeFrom': 'Thay đổi so với',
    'projects.figuresLine': 'Ngân sách {budget} · Thực tế {actual} · {percent}',
    'projects.figuresNoBudget': 'Không có ngân sách · Thực tế {actual}',
    'projects.changeLine': 'Thay đổi so với {previous}: {amount} ({percent})',
    'projects.changeLineAmount': 'Thay đổi so với {previous}: {amount}',
    'projects.section.income': 'Doanh thu',
    'projects.section.expense': 'Chi phí',
    'projects.total.income': 'Tổng doanh thu',
    'projects.total.expense': 'Tổng chi phí',
    'projects.net': 'Chênh lệch (doanh thu − chi phí)',
    'projects.noBudget': 'không có ngân sách',
    'projects.budgetsTitle': 'Ngân sách được cộng cho từng dự án',
    'projects.budgetsSummed': 'Ngân sách được cộng',
    'projects.budgetsOf': '{project}: {budgets}',
    'projects.budgetsNone': '{project}: không có ngân sách',
    'projects.whole':
      'Thực tế tính theo chiều của tài khoản: doanh thu là tiền thu được (có − nợ), chi phí là tiền chi ra (nợ − có). Không tính bút toán kết chuyển cuối năm. Dòng tổng gồm cả tài khoản không có ngân sách: ngân sách của dòng tổng cộng các tài khoản có ngân sách, còn thực tế tính mọi tài khoản, nên chi phí không có ngân sách làm tăng tỷ lệ của dòng tổng. Ngân sách của chênh lệch coi phần không có ngân sách là 0. Tỷ lệ làm tròn đến một chữ số thập phân; “—” nghĩa là không có số để chia.',
    // r45: an account disabled after the approval (postsToDisabled).
    'disabled.title': 'Ghi sổ sẽ dừng lại: có tài khoản đã ngừng sử dụng',
    'disabled.item':
      '{document} ghi vào {accounts}, tài khoản hiện đã ngừng sử dụng.',
    'disabled.titlePending':
      'Chưa thể phê duyệt: có tài khoản đã ngừng sử dụng',
    'disabled.whatSingle':
      'Nội dung đã duyệt không thay đổi, nên phê duyệt vẫn còn hiệu lực. Hãy đề nghị agent mở lại tài khoản rồi ghi sổ. Hoặc đề nghị agent hủy chứng từ nháp: khi đó phê duyệt hết hiệu lực.',
    'disabled.whatBatch':
      'Nội dung đã duyệt không thay đổi, nên phê duyệt lô vẫn còn hiệu lực. Hãy đề nghị agent mở lại tài khoản rồi ghi sổ. Hoặc đề nghị agent hủy chứng từ nháp: khi đó cả lô hết hiệu lực, các chứng từ còn lại cần yêu cầu duyệt mới.',
    'disabled.whatPending':
      'Không thể phê duyệt khi tài khoản đang ngừng sử dụng. Hãy đề nghị agent mở lại tài khoản, hoặc sửa chứng từ nháp.',
    // Issue 354: why a request no longer covers its document.
    'staleCause.title':
      'Yêu cầu này không còn áp dụng cho chứng từ',
    'staleCause.titleBatch':
      'Số chứng từ lô này không còn áp dụng: {count}',
    'staleCause.askedBeforeNumbers':
      'không ai sửa chứng từ. Yêu cầu được lập trước bản v0.4.49, còn nay phê duyệt bao gồm cả ký hiệu và số hóa đơn GTGT.',
    'staleCause.numbersNotCovered':
      'yêu cầu chưa bao gồm ký hiệu và số hóa đơn GTGT. Yêu cầu được lập trước bản v0.4.49, hoặc ký hiệu và số được nhập sau đó.',
    'staleCause.accountRateMoved':
      'không ai sửa chứng từ. Dòng không ghi tỷ giá được tính theo tỷ giá của tài khoản, và các bút toán ghi sổ hoặc bị hủy sau khi yêu cầu đã làm tỷ giá đó thay đổi.',
    'staleCause.askAgain':
      'Yêu cầu này không dùng được nữa. Agent có thể yêu cầu bạn duyệt lại.',
    'staleCause.askAgainBatch':
      'Lô sẽ dừng ở đó. Agent có thể yêu cầu duyệt lại các chứng từ còn lại.',
    'cantPost.title':
      'Ghi sổ sẽ dừng lại: hàng hoặc giá trị của hàng không còn đủ',
    'cantPost.titlePending':
      'Chưa thể phê duyệt: nếu ghi sổ bây giờ sẽ bị từ chối',
    'cantPost.pendingSingle':
      'Bạn có thể từ chối. Hoặc để chờ: khi lý do không còn nữa (ví dụ giao dịch bán số hàng đó được hủy), chứng từ có thể được phê duyệt nguyên trạng.',
    'cantPost.pendingBatch':
      'Bạn có thể từ chối cả lô; agent khi đó có thể yêu cầu duyệt lại các chứng từ còn lại. Hoặc để chờ: khi lý do không còn nữa (ví dụ giao dịch bán số hàng đó được hủy), lô có thể được phê duyệt nguyên trạng.',
    'cantPost.approvedSingle':
      'Phê duyệt vẫn còn hiệu lực: khi lý do không còn nữa (ví dụ giao dịch bán số hàng đó được hủy), chứng từ ghi sổ được. Nếu không, hãy đề nghị agent ghi sổ rồi hủy chứng từ nháp: sau khi việc ghi sổ bị từ chối, chứng từ nháp có thể hủy được và phê duyệt hết hiệu lực.',
    'cantPost.approvedBatch':
      'Phê duyệt lô vẫn còn hiệu lực: khi lý do không còn nữa (ví dụ giao dịch bán số hàng đó được hủy), lô ghi sổ được. Nếu không, hãy đề nghị agent ghi sổ lô rồi hủy chứng từ nháp: sau khi việc ghi sổ bị từ chối, chứng từ nháp có thể hủy được. Khi đó cả lô hết hiệu lực, các chứng từ còn lại cần yêu cầu duyệt mới.',
    'cantPost.pendingTill':
      'Có thể phê duyệt khi lý do không còn nữa: ví dụ hủy chứng từ đã lấy số hàng đó, rồi ghi sổ lại chứng từ ấy sau ca này. Nếu từ chối, ca chỉ có thể yêu cầu duyệt lại chính các chứng từ này.',
    'cantPost.approvedTill':
      'Phê duyệt vẫn còn hiệu lực. Khi lý do không còn nữa (ví dụ hủy chứng từ đã lấy số hàng đó, rồi ghi sổ lại chứng từ ấy sau ca này), hãy ghi sổ lô.',
    // Issue 254: an invoice's reasons (agent-tools/invoicePostable.ts).
    'cantPost.titleDiscount':
      'Ghi sổ sẽ dừng lại: chưa có tài khoản chiết khấu',
    'cantPost.titleAny':
      'Ghi sổ sẽ dừng lại: nếu ghi sổ bây giờ sẽ bị từ chối',
    'cantPost.discountWhy':
      'chứng từ có chiết khấu {amount}, nhưng công ty chưa có tài khoản chiết khấu để ghi khoản này.',
    'cantPost.discountSingle':
      'Hãy đề nghị agent đặt tài khoản chiết khấu, hoặc bỏ khoản chiết khấu, rồi yêu cầu duyệt lại.',
    'cantPost.discountBatch':
      'Hãy đề nghị agent đặt tài khoản chiết khấu, hoặc bỏ khoản chiết khấu, rồi yêu cầu duyệt lại cả lô.',
    'cantPost.discountTill':
      'Hãy đề nghị agent đặt tài khoản chiết khấu, rồi yêu cầu duyệt lại ca này.',
    'cantPost.rejectSingle':
      'Bạn cũng có thể từ chối.',
    'cantPost.rejectBatch':
      'Bạn cũng có thể từ chối cả lô.',
    'cantPost.invoice.pendingSingle':
      'Hãy từ chối. Agent khi đó có thể hủy chứng từ nháp và lập lại nếu vẫn còn phần cần xuất hóa đơn hoặc trả lại.',
    'cantPost.invoice.pendingBatch':
      'Hãy từ chối cả lô. Agent khi đó có thể hủy hóa đơn hoặc phiếu trả hàng đó, lập lại nếu vẫn còn phần cần xuất hóa đơn hoặc trả lại, rồi yêu cầu duyệt lại các chứng từ còn lại.',
    'cantPost.invoice.approvedSingle':
      'Hãy đề nghị agent ghi sổ rồi hủy chứng từ nháp: sau khi việc ghi sổ bị từ chối, chứng từ nháp có thể hủy được và phê duyệt hết hiệu lực.',
    'cantPost.invoice.approvedBatch':
      'Hãy đề nghị agent ghi sổ lô rồi hủy chứng từ nháp: sau khi việc ghi sổ bị từ chối, chứng từ nháp có thể hủy được. Khi đó cả lô hết hiệu lực, các chứng từ còn lại cần yêu cầu duyệt mới.',
    // Issue 354: an entry's lines in another currency.
    // Issue 354 (Product/UX): why, in the reader's language.
    'cantPost.entryWhy.moreThanBalance':
      '{account}: dòng này là {amount}, nhiều hơn số dư {available} của tài khoản theo các bút toán đã ghi sổ. Nếu còn thiếu một bút toán trước đó hoặc bút toán đó vẫn là bản nháp, phải ghi sổ bút toán đó trước. Nếu không, hãy đề nghị agent nhập tỷ giá cho cả dòng.',
    'cantPost.entryWhy.laterEntries':
      '{account} đã có bút toán đến ngày {latest}. Một dòng bằng {currency} ngày {date} sẽ làm thay đổi tỷ giá đã dùng cho các bút toán đó: với tài khoản này, bút toán phải được ghi sổ theo thứ tự ngày.',
    'cantPost.entryWhy.noGainAccount':
      'bút toán có lãi tỷ giá, nhưng công ty chưa có tài khoản để ghi khoản này. Hãy đề nghị agent chọn tài khoản trong thiết lập kế toán.',
    'cantPost.entryWhy.noLossAccount':
      'bút toán có lỗ tỷ giá, nhưng công ty chưa có tài khoản để ghi khoản này. Hãy đề nghị agent chọn tài khoản trong thiết lập kế toán.',
    'cantPost.entry.pendingSingle':
      'Hãy đề nghị agent xử lý theo lý do nêu trên, hoặc từ chối. Nếu sau đó bút toán hoặc số tiền thay đổi, agent sẽ yêu cầu bạn duyệt lại.',
    'cantPost.entry.pendingBatch':
      'Hãy đề nghị agent xử lý theo lý do nêu trên, hoặc từ chối cả lô. Nếu sau đó bút toán hoặc số tiền thay đổi, agent sẽ yêu cầu duyệt lại cả lô.',
    'cantPost.entry.approvedSingle':
      'Hãy đề nghị agent xử lý theo lý do nêu trên. Nếu sau đó bút toán hoặc số tiền thay đổi, phê duyệt này không còn áp dụng cho bút toán và agent sẽ yêu cầu bạn duyệt lại.',
    'cantPost.entry.approvedBatch':
      'Hãy đề nghị agent xử lý theo lý do nêu trên. Nếu sau đó bút toán hoặc số tiền thay đổi, phê duyệt này không còn áp dụng cho bút toán và agent sẽ yêu cầu duyệt lại các chứng từ chưa ghi sổ.',
    'cantPost.openBatch': 'Mở lô {batch} để quyết định',
    'cantPost.before':
      'Số chứng từ vẫn ghi sổ trước chứng từ này: {count}. Ghi sổ dừng ở đó; các chứng từ sau không được ghi sổ.',
    'cantPost.beforeNone':
      'Không có chứng từ nào ghi sổ trước chứng từ này: ghi sổ dừng ở đó, các chứng từ sau không được ghi sổ.',
    'block.cantPost': 'nếu ghi sổ bây giờ sẽ bị từ chối',
    'block.budgetBaseGone': 'ngân sách mà bản này sửa đổi không còn chính thức',
    'block.postsToDisabled': 'có chứng từ ghi vào tài khoản đã ngừng sử dụng',
    // r40 (#24): India GST: the register, GSTR-1, GSTR-3B's warnings, refusals.
    'nav.gst': 'Sổ GST',
    'gst.title': 'Sổ GST',
    'gst.intro':
      'Hóa đơn và chứng từ điều chỉnh bán ra hoặc mua vào đã ghi sổ, mỗi loại GST một dòng, thuế lấy từ sổ cái. Chỉ để xem: tờ khai nộp trên cổng GST.',
    'gst.notIndia': 'Sổ GST dành cho công ty tại Ấn Độ.',
    'gst.kind': 'Sổ',
    'gst.kind.sales': 'Bán ra',
    'gst.kind.purchase': 'Mua vào',
    'gst.company': 'GSTIN công ty {gstin} · bang {state}',
    'gst.none': 'không có',
    'gst.noRows': 'Không có gì được ghi sổ trong kỳ này.',
    'gst.issuesTitle': 'Cần sửa trước khi lập tờ khai',
    'gst.col.invoice': 'Hóa đơn',
    'gst.col.party': 'Đối tượng',
    'gst.col.placeOfSupply': 'Nơi cung cấp',
    'gst.col.supply': 'Loại',
    'gst.col.taxableValue': 'Giá trị tính thuế',
    'gst.col.cess': 'Cess',
    'gst.col.afterTax': 'Điều chỉnh sau thuế',
    'gst.col.invoiceValue': 'Giá trị hóa đơn',
    'gst.col.rate': 'Thuế suất',
    'gst.creditNote': 'Giảm trừ cho {against}',
    'gst.debitNote': 'Điều chỉnh cho {against}',
    'gst.unregistered': 'chưa đăng ký',
    'gst.state.inter': 'liên bang',
    'gst.state.intra': 'trong bang',
    'gst.state.unknown': 'chưa rõ bang',
    'gst.rate': '{rate}%',
    'gst.supply.nil': 'Thuế suất 0',
    'gst.supply.exempt': 'Miễn thuế',
    'gst.supply.nonGst': 'Ngoài GST',
    'gst.noHsn': 'không có HSN',
    'gst.total': 'Cộng ({count})',
    'gst.help':
      'Giá trị tính thuế là giá trị dùng để tính thuế. Điều chỉnh sau thuế là phần còn lại của giá trị hóa đơn: điểm thưởng đã dùng, chiết khấu trên hóa đơn, làm tròn. Giá trị tính thuế + thuế + điều chỉnh = giá trị hóa đơn. Mỗi loại thuế lấy từ sổ cái.',
    'gst.issue.PLACE_OF_SUPPLY_UNKNOWN':
      'không có nơi cung cấp: đối tượng không có bang (không có địa chỉ và GSTIN).',
    'gst.issue.IGST_ON_INTRA_STATE_SUPPLY':
      'tính IGST cho giao dịch trong cùng một bang: phải là CGST và SGST.',
    'gst.issue.CGST_ON_INTER_STATE_SUPPLY':
      'tính CGST và SGST cho giao dịch giữa hai bang: phải là IGST.',
    'gst.issue.MIXED_TAX_HEADS': 'một hóa đơn có cả IGST và CGST/SGST.',
    'gst.issue.COMPANY_STATE_UNKNOWN':
      'chưa rõ bang của công ty: hãy khai GSTIN hoặc địa chỉ công ty.',
    'gst.issue.AFTER_TAX_REDUCTION':
      'có khoản giảm sau thuế từ một rupee trở lên (điểm thưởng, chiết khấu trên hóa đơn): thuế đã tính trên giá trị trước khoản giảm.',
    'gst.issue.HSN_MISSING': 'có mặt hàng không có mã HSN hoặc SAC.',
    'gst.issue.SHIPPING_BILL_MISSING':
      'hàng hóa xuất khẩu chưa có tờ khai (shipping bill): bảng 6A cần mã cảng, số và ngày.',
    'gst.issue.GST_JOURNAL_ENTRIES':
      'Bút toán trên tài khoản GST trong kỳ: {count} (Nợ {debit}, Có {credit}). GSTR-3B chỉ lấy từ hóa đơn đã ghi sổ nên không có các bút toán này: hãy kiểm tra xem có bút toán nào cần đưa vào tờ khai trước khi nộp.',
    'gst.refusal.PLACE_OF_SUPPLY_LOCKED':
      'Không thể đổi nơi cung cấp của đối tượng: đối tượng có hóa đơn ghi sổ trước khi địa chỉ được lưu kèm hóa đơn, và tờ khai đã nộp đọc địa chỉ như hiện tại.',
    'gst.refusal.GSTIN_LOCKED':
      'Không thể đổi GSTIN của đối tượng khi đã có hóa đơn hoặc chứng từ điều chỉnh ghi sổ: tờ khai đã nộp sẽ bị chuyển giữa B2B và B2C. Hãy tạo đối tượng mới cho lần đăng ký mới.',
    'gstr1.intro':
      'Các bảng của GSTR-1 lấy từ sổ GST, cho kỳ đã chọn. File CSV của từng bảng theo cột của cổng GST.',
    'gstr1.empty': 'Bảng này không có gì trong kỳ.',
    'gstr1.table.b2b': '4A · B2B: cho người đã đăng ký',
    'gstr1.table.b2cl':
      '5 · B2CL: giao dịch liên bang lớn cho người chưa đăng ký',
    'gstr1.table.b2cs': '7 · B2CS: giao dịch khác cho người chưa đăng ký',
    'gstr1.table.exp': '6A · EXP: xuất khẩu',
    'field.gstExport': 'Xuất khẩu',
    'field.shippingBill': 'Tờ khai xuất khẩu',
    'gst.export.WPAY': 'có nộp IGST (WPAY)',
    'gst.export.WOPAY': 'theo bảo lãnh hoặc LUT, không nộp IGST (WOPAY)',
    'gst.shippingBill.value': 'Số {number}, {date}, cảng {port}',
    'gst.shippingBill.none': 'chưa ghi nhận: bảng 6A cần mã cảng, số và ngày',
    'gstr1.col.exportType': 'Loại xuất khẩu',
    'gstr1.col.shippingBill': 'Tờ khai xuất khẩu',
    'gstr1.col.urType': 'Loại UR',
    'gstr1.urType.B2CL': 'B2CL: giao dịch liên bang giá trị lớn',
    'gstr1.urType.EXPWP': 'EXPWP: xuất khẩu có nộp IGST',
    'gstr1.urType.EXPWOP': 'EXPWOP: xuất khẩu không nộp IGST',
    'gstr1.table.cdnr': '9B · CDNR: chứng từ điều chỉnh cho người đã đăng ký',
    'gstr1.table.cdnur':
      '9B · CDNUR: chứng từ điều chỉnh cho người chưa đăng ký',
    'gstr1.table.nil': '8 · Thuế suất 0, miễn thuế và ngoài GST',
    'gstr1.table.hsn': '12 · Tổng hợp theo HSN',
    'gstr1.col.supplies': 'Giao dịch',
    'gstr1.col.quantity': 'Số lượng',
    'gstr1.nil.inter.registered': 'Liên bang, cho người đã đăng ký',
    'gstr1.nil.inter.unregistered': 'Liên bang, cho người chưa đăng ký',
    'gstr1.nil.intra.registered': 'Trong bang, cho người đã đăng ký',
    'gstr1.nil.intra.unregistered': 'Trong bang, cho người chưa đăng ký',
    'gstr1.notFilledTitle': 'Các bảng Pacioli không lập',
    'gstr1.tableNo': 'Bảng {table}',
    'gstr1.notFilled.6B_6C':
      'giao dịch cho đơn vị và nhà phát triển SEZ, và xuất khẩu tại chỗ: chưa ghi nhận riêng (xuất khẩu ở 6A).',
    'gstr1.notFilled.11':
      'tiền ứng trước đã nhận và điều chỉnh: chưa ghi nhận GST trên tiền ứng trước.',
    'gstr1.notFilled.9A_9C_10':
      'sửa đổi: hóa đơn đã ghi sổ chỉ được điều chỉnh bằng chứng từ điều chỉnh, và chứng từ điều chỉnh chỉ bằng chứng từ khác.',
    'gstr1.notFilled.13': 'chứng từ đã phát hành: chưa đếm.',
    'gstr1.notFilled.14_15':
      'giao dịch qua sàn thương mại điện tử: chưa ghi nhận.',
    'forms.warningsTitle': 'Cần kiểm tra trước khi nộp',
    // Task vn10 (issues 108 and 110): what B03's lines 21 to 36 can't place.
    'forms.cashLines.materials':
      'Vật tư xuất kho dùng cho tài sản. Số tiền này đang ở mã số 21 như thể trả tiền trong kỳ, và đã loại khỏi tăng, giảm hàng tồn kho.',
    'forms.cashLines.bondPaid':
      'Có khoản chi tiền ghi vào trái phiếu phát hành (343) trong kỳ có phát hành trái phiếu. Khoản này ở mã số 34 như trả nợ gốc. Nếu đó là chi phí phát hành trái phiếu, hãy trừ vào mã số 33.',
    'forms.cashLines.stakeFromLoan':
      'Một khoản đầu tư vào đơn vị khác được trả thẳng từ tiền vay, không có tiền đi qua tài khoản của doanh nghiệp. Khoản này không ở mã số nào. Thông tư không nói khoản vay và khoản đầu tư này có thuộc biểu mẫu hay không: hãy hỏi kế toán trước khi nộp.',
    'forms.cashLines.stakePaid':
      'Có tiền trả cho, hoặc nhận lại từ, bên bán khoản đầu tư vào đơn vị khác, và sổ không nói rõ trả cho gì. Khoản này ở mã số 25 (B03-DN) hoặc 23 (B03-DNN), tối đa bằng giá trị khoản đầu tư. Hãy gắn khoản thanh toán với hóa đơn, hoặc kiểm tra số tiền.',
    'forms.cashLines.soldApart':
      'Một khoản đầu tư vào đơn vị khác hoặc BĐSĐT được ghi giảm trong một bút toán chưa có đủ tiền. Phần tiền thu riêng đang ở hoạt động kinh doanh. Tiền này thuộc mã số 22 nếu là BĐSĐT, và mã số 26 (B03-DN) hoặc 24 (B03-DNN) nếu là khoản đầu tư, trong kỳ thu được tiền. Hãy sửa biểu mẫu trước khi nộp.',
    'forms.cashLines.saleReceivedApart':
      'Một phần người mua còn nợ cho khoản đầu tư vào đơn vị khác hoặc BĐSĐT bán chịu được thanh toán không bằng tiền trong bút toán này: đã nhận trước khi bán (ứng trước), hoặc bù trừ với tài khoản khác (tiền đặt cọc, hoặc khoản phải trả người mua). Khoản này không ở mã số đầu tư nào. Tối đa số tiền ghi bên cạnh có thể là tiền bán. Nếu đã nhận bằng tiền thì thuộc mã số 22 nếu là BĐSĐT, và mã số 26 (B03-DN) hoặc 24 (B03-DNN) nếu là khoản đầu tư, trong kỳ nhận tiền. Hãy sửa biểu mẫu trước khi nộp.',
    'forms.cashLines.settledApart': 'tối đa {amount} có thể là tiền bán',
    'forms.cashLines.saleReceivedUnclear':
      'Người mua còn nợ cả khoản đầu tư vào đơn vị khác hoặc BĐSĐT bán chịu và các khoản khác đã trả tiền, và khoản thu không gắn với bút toán bán. Khoản này đang ở hoạt động kinh doanh. Nếu là tiền bán thì thuộc mã số 22 nếu là BĐSĐT, và mã số 26 (B03-DN) hoặc 24 (B03-DNN) nếu là khoản đầu tư, tối đa bằng số còn nợ cho khoản bán (ghi bên cạnh). Hãy gắn khoản thu với bút toán bán, hoặc sửa biểu mẫu trước khi nộp.',
    'forms.cashLines.owedForSale': 'còn nợ {amount} cho khoản bán',
    'forms.cashLines.fullForm':
      'Các mã số là của {form}, mẫu đầy đủ.',
    'forms.interest.counted':
      'Lãi vay trên biểu mẫu này lấy từ các tài khoản: {list}.',
    'forms.interest.none':
      'Lãi vay chưa có số liệu riêng trên biểu mẫu này: hệ thống tài khoản ghi lãi vay chung với chi phí tài chính khác, và Pacioli không tự đoán phần nào là lãi vay.',
    'forms.interest.ownerOnly':
      'Chủ sở hữu có thể chọn các tài khoản ghi lãi vay.',
    'forms.interest.choose':
      'Chọn các tài khoản ghi lãi vay',
    'forms.interest.change':
      'Đổi tài khoản',
    'forms.interest.help':
      'Đánh dấu các tài khoản chi phí tài chính (635) ghi lãi tiền vay. Một tài khoản gồm cả các tài khoản con. Báo cáo kết quả kinh doanh, báo cáo lưu chuyển tiền tệ và thuyết minh sẽ dùng danh sách này, kể cả cho các năm trước.',
    'forms.interest.capToo':
      'Trang thuế TNDN dùng chung danh sách này để tính mức khống chế chi phí lãi vay.',
    'forms.interest.capMoves':
      'Trang thuế TNDN dùng chung danh sách này để tính mức khống chế chi phí lãi vay. Doanh nghiệp có bên liên kết, nên lưu ở đây cũng làm thay đổi mức khống chế đó.',
    'forms.interest.noAccount':
      'Hệ thống tài khoản không có tài khoản 635, nên không có lãi vay để trình bày.',
    'forms.interest.single':
      '635 chưa có tài khoản con. Nếu đánh dấu, toàn bộ số trên 635 được tính là lãi vay, trừ chênh lệch tỷ giá do Pacioli tự ghi. Để trình bày riêng lãi vay, hãy nhờ agent của bạn mở một tài khoản riêng, ví dụ 6351, và chuyển lãi vay sang đó.',
    'forms.interest.save':
      'Lưu',
    'forms.interest.saving':
      'Đang lưu…',
    'forms.interest.cancel':
      'Hủy',
    'forms.interest.reason':
      'Lưu trên trang biểu mẫu',
    'forms.cashLines.interestUnclear':
      'Có thể có trả lãi vay ở đây, và sổ không nói rõ: tài khoản được trả (ví dụ 335) còn khoản nợ khác, hoặc lãi đã trả trước (242). Khoản tiền ở mã số của tài khoản đó, không ở mã số lãi vay đã trả. Một tài khoản riêng chỉ ghi lãi vay, ví dụ 3351, sẽ làm rõ điều này.',
    'forms.cashLines.bondRepo':
      'Có tiền thu hoặc chi từ giao dịch mua bán lại trái phiếu Chính phủ (tài khoản 171). Khoản này đang ở mã số 16 và 17, vì tài khoản không cho biết doanh nghiệp là bên bán hay bên mua. Nếu là bên bán, khoản này thuộc mã số 33 và 34. Nếu là bên mua, khoản này thuộc mã số 23 và 24. Agent của bạn có thể ghi nhận doanh nghiệp là bên nào, và biểu mẫu sẽ theo đó.',
    'forms.cashLines.preferredShares':
      'Có tiền thu hoặc chi cho cổ phiếu ưu đãi (tài khoản 41112). Khoản này đang ở mã số 31 và 32, như vốn chủ sở hữu. Nếu doanh nghiệp có nghĩa vụ mua lại cổ phiếu, đây là nợ phải trả và khoản tiền thuộc mã số 33 và 34. Agent của bạn có thể ghi nhận điều đó, và biểu mẫu sẽ theo đó.',
    'forms.cashLines.incomeTax':
      'Một khoản đầu tư hoặc tài chính được bù trừ với thuế thu nhập doanh nghiệp, không phát sinh tiền. Khoản này vẫn nằm ở mã số của nó.',
    'forms.cashLines.assetOtherAccount':
      'Tài sản cố định được ghi đối ứng với tài khoản không phải của nhà cung cấp, như thuế nhập khẩu. Số tiền đang ở mã số 21 như thể trả tiền trong kỳ.',
    'forms.cashLines.foreignInvoice':
      'Đã thanh toán hóa đơn ngoại tệ có tài sản cố định. Mã số 21 ghi tài sản theo tỷ giá của hóa đơn; chênh lệch tỷ giá nằm ở hoạt động kinh doanh.',
    'forms.cashLines.partlyCash':
      'Khoản nợ mua tài sản cố định được tất toán bằng tài khoản khác, không bằng tiền. Khoản này đang ở mã số 21 như thể đã trả tiền.',
    'forms.cashLines.refund':
      'Nhà cung cấp nhận lại tài sản cố định đã trả tiền nhưng khoản tiền không gắn với hóa đơn trả lại. Khoản này được trừ khỏi mã số 21.',
    'forms.cashLines.unlinkedPayment':
      'Khoản trả cho nhà cung cấp còn hóa đơn tài sản cố định chưa thanh toán nhưng không gắn với hóa đơn nào. Khoản này đang ở mã số 21 như thể trả tiền mua tài sản. Hãy gắn với hóa đơn đã thanh toán.',
    'forms.cashLines.paidInAdvance':
      'Tài sản cố định mua của nhà cung cấp đã được ứng trước tiền. Khoản ứng trước ở mã số 21 cùng với hóa đơn. Khoản này được trả từ kỳ trước, hoặc chưa gắn với hóa đơn.',
    'forms.cashLines.openAdvance':
      'Nhà cung cấp được ứng trước tiền nhưng chưa có hóa đơn. Khoản ứng trước đang nằm trong các khoản phải trả. Nếu ứng trước cho nhà thầu xây dựng, khoản này thuộc mã số 21 của kỳ trả tiền: hãy sửa trên biểu mẫu trước khi nộp. Pacioli sẽ chuyển sang đó khi ghi sổ hóa đơn của nhà thầu. Nếu ứng trước cho việc khác, giữ nguyên.',
    'forms.cashLines.advanceFreed':
      'Bút toán này cho thấy một khoản thanh toán trước đó cho nhà cung cấp chưa có hóa đơn. Từ bút toán này, đó là khoản ứng trước, nằm trong các khoản phải trả. Nếu là tiền ứng cho nhà thầu xây dựng, khoản này thuộc mã số 21 của kỳ này: hãy sửa biểu mẫu trước khi nộp. Pacioli sẽ chuyển khoản này sang mã số 21 khi ghi sổ hóa đơn của nhà thầu. Nếu là khoản khác thì giữ nguyên.',
    'forms.cashLines.correctedHere':
      'Mã số 21 được điều chỉnh tại đây: bút toán này cho thấy một khoản thanh toán trước đó, không gắn với hóa đơn nào, là trả cho khoản khác với khoản Pacioli đã tính. Biểu mẫu đã nộp giữ nguyên.',
    'forms.cashLines.advanceBilledLater':
      'Khoản ứng trước cho nhà thầu xây dựng nằm ở mã số 21 do có hóa đơn ghi ngày sau kỳ này. Trước khi ghi sổ hóa đơn, khoản này nằm trong các khoản phải trả. Biểu mẫu đã nộp vẫn theo cách chia cũ; các số tổng không đổi.',
    'forms.cashLines.moved': '{amount} chuyển từ các khoản phải trả sang mã số 21 theo hóa đơn',
    'forms.cashLines.assetByJournal':
      'Đã trả tiền cho nhà cung cấp còn nợ cả tiền tài sản cố định và khoản khác. Khoản thanh toán ở mã số 21, tối đa bằng giá trị tài sản.',
    'forms.statement.gstr3b': 'GSTR-3B',
    // #47: sales and purchase orders.
    'nav.orders': 'Đơn hàng',
    'docType.SalesOrder': 'Đơn bán hàng',
    'docType.PurchaseOrder': 'Đơn mua hàng',
    'docType.Budget': 'Ngân sách',
    'field.order': 'Đơn hàng',
    'docPage.fromOrder': 'Lập từ đơn hàng',
    'orders.title': 'Đơn hàng',
    'orders.intro':
      'Đơn bán và đơn mua, và tiến độ của từng dòng. Đơn hàng không bao giờ ghi sổ: hóa đơn, phiếu xuất và phiếu nhập lập từ đơn được duyệt như mọi chứng từ khác.',
    'orders.side.label': 'Loại đơn',
    'orders.side.sales': 'Đơn bán hàng',
    'orders.side.purchase': 'Đơn mua hàng',
    'orders.filter.label': 'Đơn nào',
    'orders.filter.open': 'Đang mở',
    'orders.filter.toDeliver': 'Còn giao hoặc nhận',
    'orders.filter.toBill': 'Còn lập hóa đơn',
    'orders.filter.all': 'Tất cả',
    'orders.empty.open':
      'Không có đơn đang mở: không đơn đã xác nhận nào còn hàng phải giao hoặc hóa đơn phải lập.',
    'orders.empty.toDeliver': 'Không còn gì phải giao hoặc nhận.',
    'orders.empty.toBill': 'Không còn gì phải lập hóa đơn.',
    'orders.empty.all': 'Chưa có đơn hàng.',
    'orders.count.other': '{count} đơn hàng',
    'orders.col.order': 'Đơn hàng',
    'orders.col.customer': 'Khách hàng',
    'orders.col.supplier': 'Nhà cung cấp',
    'orders.col.expected': 'Ngày dự kiến',
    'orders.col.state': 'Trạng thái',
    'orders.col.total': 'Tổng cộng',
    'orders.col.left': 'Còn lại',
    'orders.col.ordered': 'Đã đặt',
    'orders.col.delivered': 'Đã giao',
    'orders.col.received': 'Đã nhận',
    'orders.col.billed': 'Đã lập hóa đơn',
    'orders.col.returned': 'Trả lại',
    'orders.col.lineLeft': 'Còn lại',
    'orders.status.draft': 'Nháp',
    'orders.status.confirmed': 'Đã xác nhận',
    'orders.status.closed': 'Đã đóng',
    'orders.status.cancelled': 'Đã hủy',
    'orders.state.open': 'Chưa giao',
    'orders.state.partlyDone': 'Đã giao hoặc lập hóa đơn một phần',
    'orders.state.delivered': 'Đã giao đủ, chưa lập đủ hóa đơn',
    'orders.state.billed': 'Đã lập đủ hóa đơn, chưa giao đủ',
    'orders.state.completed': 'Hoàn tất',
    // #75 (S3-5, lead ui r101): an order with nothing to deliver (services
    // only), sales or purchase alike.
    'orders.state.toBill': 'Chờ lập hóa đơn',
    'orders.state.partlyBilled': 'Đã lập hóa đơn một phần',
    'orders.state.purchase.open': 'Chưa nhận hàng',
    'orders.state.purchase.partlyDone': 'Đã nhận hàng hoặc hóa đơn một phần',
    'orders.state.purchase.delivered': 'Đã nhận đủ hàng, chưa đủ hóa đơn',
    'orders.state.purchase.billed': 'Đã đủ hóa đơn, chưa nhận đủ hàng',
    'orders.left.toDeliver.other': '{count} dòng còn phải giao',
    'orders.left.toReceive.other': '{count} dòng còn phải nhận',
    'orders.left.toBill.other': '{count} dòng còn phải lập hóa đơn',
    'orders.left.none': 'Không còn gì',
    'orders.lineLeft.toDeliver': 'còn giao {quantity}',
    'orders.lineLeft.toReceive': 'còn nhận {quantity}',
    'orders.lineLeft.toBill': 'còn lập hóa đơn {quantity}',
    'orders.notStock': 'Không phải hàng tồn kho: không có gì để giao',
    'orders.inDrafts': '{quantity} trong bản nháp',
    'orders.returned.split.sales':
      '{delivery} hàng trả về, {billing} đã ghi giảm',
    'orders.returned.split.purchase':
      '{delivery} hàng trả lại nhà cung cấp, {billing} đã ghi giảm',
    'orders.back': 'Tất cả đơn hàng',
    'orders.neverPosts':
      'Đơn hàng không bao giờ ghi sổ. Những gì lập từ đơn (hóa đơn, phiếu xuất, phiếu nhập) được gửi đến bạn duyệt như mọi chứng từ khác.',
    'orders.ended.closed':
      'Đã đóng: không chờ thêm gì từ đơn này. Lý do: {reason}',
    'orders.ended.cancelled': 'Đã hủy. Lý do: {reason}',
    'orders.noReason': 'không có lý do',
    'orders.expected.sales': 'Giao trước ngày',
    'orders.expected.purchase': 'Dự kiến nhận ngày',
    'orders.rateInfo': 'tỷ giá {rate}, để tham khảo',
    'orders.paymentTerms': 'Thời hạn thanh toán',
    'orders.days': '{days} ngày',
    'orders.fromQuote': 'Từ báo giá',
    'orders.netTotal': 'Cộng tiền hàng',
    'orders.grandTotal': 'Tổng cộng',
    'orders.terms': 'Điều khoản',
    'orders.documents': 'Lập từ đơn này',
    'orders.noDocuments': 'Chưa lập gì từ đơn này.',
    'orders.made.draft': 'Nháp',
    'orders.made.posted': 'Đã ghi sổ',
    'orders.made.cancelled': 'Đã hủy',
    'orders.refusal.ORDER_QUANTITY_REFUSED':
      'Không gửi duyệt: các chứng từ này sẽ vượt số lượng đã đặt của một dòng đơn hàng (tính cả phần đã giao hoặc đã lập hóa đơn trước đó).',
    // #46: several companies.
    'nav.companies': 'Công ty',
    'companies.title': 'Công ty',
    'companies.intro':
      'Mỗi công ty có sổ sách riêng và hai mã riêng: mã người duyệt cho bạn, mã agent cho agent của công ty đó.',
    'companies.current': 'Bạn đang đăng nhập vào',
    'companies.switchHow':
      'Để làm việc ở công ty khác, hãy đăng xuất rồi đăng nhập bằng mã người duyệt của công ty đó. Pacioli không giữ mã nào của công ty khác.',
    'companies.switch': 'Đăng xuất để chuyển công ty',
    'companies.notOwner':
      'Chỉ chủ cài đặt (mã người duyệt của công ty đầu tiên) mới xem được mọi công ty và tạo công ty mới.',
    'companies.list': 'Mọi công ty',
    'companies.group.current': 'Đang đăng nhập vào',
    'companies.col.name': 'Công ty',
    'companies.col.id': 'Mã định danh',
    'companies.col.country': 'Quốc gia',
    'companies.col.currency': 'Tiền tệ',
    'companies.thisOne': 'công ty này',
    'companies.brokenTitle': 'Thư mục không mở được',
    'companies.broken.incomplete': 'chưa đủ: thư mục thiếu tệp hoặc thiếu mã',
    'companies.broken.company_limit':
      'chưa mở: đã đạt số công ty mở cùng lúc tối đa (PACIOLI_MAX_OPEN_COMPANIES)',
    'companies.broken.open_failed':
      'không mở được tệp (lý do có trong nhật ký máy chủ)',
    'companies.broken.duplicate_tokens':
      'thư mục này giữ cùng mã với một thư mục khác nên không được mở: hãy chuyển các thư mục trùng ra chỗ khác, chỉ giữ lại một',
    'companies.broken.whatif_copy':
      'tệp của nó là một bản sao giả định (what-if), không bao giờ được mở như sổ sách của công ty: hãy đặt lại tệp sổ sách của chính công ty, hoặc khôi phục từ một bản sao lưu (backups/)',
    'companies.made': 'Đã tạo {name}.',
    'companies.token.approverToken': 'Mã người duyệt của công ty',
    'companies.token.approverTokenHelp':
      'Của bạn: dùng để đăng nhập vào công ty này và duyệt. Không bao giờ đưa cho agent.',
    'companies.token.agentToken': 'Mã agent của công ty',
    'companies.token.agentTokenHelp':
      'Chỉ dành cho agent của công ty này: với mã này agent lập nháp, không bao giờ duyệt.',
    'companies.notAgain':
      'Chỉ hiện trên trang này. Bạn có thể hiện lại từ danh sách; mỗi lần đều được ghi lại.',
    'companies.saved': 'Tôi đã lưu cả hai',
    'companies.new.title': 'Công ty mới',
    'companies.new.intro':
      'Một công ty riêng trên bản cài đặt này, với sổ sách và mã riêng.',
    'companies.new.advanced': 'Nâng cao',
    'companies.keyRule':
      'Mã agent của bất kỳ công ty nào đang mở, và mã người duyệt của một công ty thêm, có thể được hiện lại ở đây; mỗi lần hiện đều được ghi lại. Mã người duyệt của chính bạn và mã đăng nhập của thu ngân không bao giờ được hiện lại.',
    'companies.new.id': 'Mã định danh',
    'companies.new.idHelp':
      'Chữ thường, chữ số và gạch nối, tối đa 40 ký tự; đó là tên thư mục của công ty.',
    'companies.new.idRequired': 'Hãy nhập mã định danh.',
    'companies.new.idBad':
      'Chỉ chữ thường, chữ số và gạch nối, tối đa 40 ký tự, và không phải “main”.',
    'companies.new.nameRequired': 'Hãy nhập tên công ty.',
    'companies.new.countryRequired': 'Hãy nhập quốc gia.',
    'companies.new.countryHelp':
      'Bằng tiếng Anh, như trang thiết lập ghi, ví dụ Vietnam, India, United States.',
    'companies.new.currencyHelp':
      'Không bắt buộc: mặc định là tiền tệ của quốc gia.',
    'companies.new.send': 'Tạo công ty',
    'companies.refused.ownerOnly':
      'Chỉ chủ cài đặt (mã người duyệt của công ty đầu tiên) mới tạo được công ty.',
    'companies.refused.id':
      'Không dùng được mã định danh đó: chữ thường, chữ số và gạch nối, tối đa 40 ký tự, không phải “main”.',
    'companies.refused.exists': 'Đã có công ty với mã định danh đó.',
    'companies.refused.fields': 'Công ty cần có tên và quốc gia.',
    'companies.refused.limit':
      'Đã mở đủ số công ty được mở cùng lúc. Hãy hỏi người quản lý bản cài đặt này.',
    'companies.refused.noDataDir':
      'Công ty gốc của bản cài đặt này chưa nằm trên tệp, nên chưa tạo thêm công ty được.',
    'companies.col.actions': 'Việc có thể làm',
    'companies.col.archivedAt': 'Lưu trữ lúc',
    'companies.rename': 'Đổi tên',
    'companies.archive': 'Lưu trữ',
    'companies.unarchive': 'Mở lại',
    'companies.reveal': 'Xem mã người duyệt',
    'companies.archivedTitle': 'Công ty đã lưu trữ',
    'companies.archivedIntro':
      'Vẫn giữ trên đĩa, không mở. Khi mở lại, công ty được sao lưu trước rồi mới mở.',
    'companies.revealed': 'Mã người duyệt của {name}',
    'companies.revealedNotAgain':
      'Chỉ hiện trên trang này. Bạn có thể hiện lại từ danh sách; mỗi lần đều được ghi lại.',
    'companies.revealedSaved': 'Tôi đã lưu mã',
    'companies.new.chooseCountry': 'Chọn quốc gia',
    'companies.new.countryListHelp':
      'Tiền tệ, hệ thống tài khoản và năm tài chính theo quốc gia; đổi nếu cần.',
    'companies.act.title.rename': 'Đổi tên {name}',
    'companies.act.title.archive': 'Lưu trữ {name}',
    'companies.act.title.unarchive': 'Mở lại {name}',
    'companies.act.title.reveal': 'Xem mã người duyệt của {name}',
    'companies.act.what.rename':
      'Chỉ đổi tên công ty; mã định danh, sổ sách và các mã truy cập giữ nguyên.',
    // tools r124 (lead r122 S4): the workspace is free only when it holds one.
    'companies.act.what.archive':
      '{name} sẽ đóng: các mã truy cập ngừng hoạt động và công ty không còn mở. Sổ sách vẫn trên đĩa. Nếu còn chứng từ đã duyệt chưa ghi sổ thì không lưu trữ được.',
    'companies.act.what.archiveLinked':
      '{name} sẽ đóng: các mã truy cập ngừng hoạt động, công ty không còn mở và không gian làm việc {slug} được để trống cho công ty khác. Sổ sách vẫn trên đĩa. Nếu còn chứng từ đã duyệt chưa ghi sổ thì không lưu trữ được.',
    'companies.act.what.unarchive':
      '{name} được sao lưu trước, rồi mở lại với các mã truy cập của chính nó, chưa liên kết với không gian làm việc nào.',
    'companies.act.what.reveal':
      'Mã người duyệt chỉ hiện trên trang này, và lần hiện được ghi lại. Ai có mã này thì duyệt được cho {name}: không bao giờ đưa cho agent.',
    'companies.act.send.rename': 'Đổi tên',
    'companies.act.send.archive': 'Lưu trữ',
    'companies.act.send.unarchive': 'Mở lại',
    'companies.act.send.reveal': 'Hiện mã',
    'companies.act.reason': 'Lý do',
    'companies.act.reasonHelp':
      'Ghi vào nhật ký thao tác, kèm tên bạn ({name}).',
    'companies.act.reasonRequired': 'Hãy nêu lý do.',
    'companies.rename.name': 'Tên mới',
    'companies.rename.required': 'Hãy nhập tên.',
    'companies.rename.tooLong': 'Tối đa 200 ký tự.',
    'companies.done.archived': 'Đã lưu trữ {name}.',
    'companies.done.unarchived':
      'Đã mở lại {name}. Bản sao lưu trước đó: {backup}',
    'companies.done.unarchivedNoBackup':
      'Đã mở lại {name}. Không cần sao lưu: {reason}.',
    'companies.done.renamed': 'Đã đổi tên: {before} nay là {after}.',
    'companies.pending.approvals': 'Phê duyệt:',
    'companies.pending.batches': 'Lô:',
    'companies.pending.where':
      'Đây là của công ty đó: đăng nhập bằng mã người duyệt của công ty đó để ghi sổ hoặc từ chối, rồi lưu trữ.',
    'companies.refused.ownerFields': 'Thao tác cần tên của bạn và lý do.',
    'companies.refused.notFound': 'Không có công ty này.',
    'companies.refused.archived': 'Công ty này đã được lưu trữ.',
    'companies.refused.notArchived': 'Công ty này chưa được lưu trữ.',
    'companies.refused.hasPending':
      'Công ty này còn chứng từ đã duyệt chưa ghi sổ.',
    'companies.refused.busy':
      'Công ty này vẫn đang xử lý yêu cầu; chưa có gì thay đổi. Hãy thử lại sau ít phút.',
    'companies.refused.mainNotArchivable':
      'Không thể lưu trữ công ty gốc của bản cài đặt này.',
    'companies.refused.mainTokenNotShown':
      'Mã người duyệt của công ty gốc không hiện ở đây.',
    'companies.refused.confirmRequired': 'Cần bạn xác nhận trước khi hiện mã.',
    'companies.refused.backupFailed': 'Sao lưu thất bại nên chưa mở gì.',
    'companies.refused.notReady':
      'Tệp của công ty này đang mở; hãy thử lại sau.',
    'companies.refused.incomplete':
      'Thư mục của công ty này thiếu mã truy cập; chưa mở gì.',
    'companies.refused.tokenTaken':
      'Một mã của công ty này đã thuộc công ty khác; mỗi công ty có mã riêng.',
    'companies.refused.tokenRequired':
      'Bản cài đặt này có nhiều công ty: hãy đăng nhập bằng mã của chính công ty đó.',
    'companies.refused.mismatch': 'Mã này là của công ty khác.',
    'companies.refused.archiveFailed':
      'Đã đóng công ty nhưng lưu trữ thất bại: công ty vẫn đóng và các mã truy cập bị từ chối. Hãy khởi động lại Pacioli để mở lại.',
    'companies.refused.duplicateTokens':
      'Một thư mục khác cũng giữ các mã của công ty này nên chưa mở gì. Hãy chuyển bản sao ra chỗ khác rồi mở lại.',
    'companies.refused.whatIfCopy':
      'Tệp của công ty này là một bản sao giả định (what-if), không bao giờ được mở như sổ sách của công ty, nên chưa mở gì. Hãy đặt lại tệp sổ sách của chính công ty rồi mở lại.',
    // #83 (lead r101): a company and its RealTimeX workspace.
    'companies.refused.workspaceSlug':
      'Pacioli không thể giữ tên không gian làm việc này: chỉ dùng chữ, số, dấu chấm, gạch ngang hoặc gạch dưới, tối đa 100 ký tự.',
    'companies.refused.companyBound':
      'Công ty này đã được liên kết với một không gian làm việc. Hãy bỏ liên kết trước.',
    'companies.refused.workspaceHasCompany':
      'Không gian làm việc đó đã giữ sổ của công ty khác. Mỗi không gian làm việc chỉ giữ một công ty.',
    'companies.refused.companyNotBound':
      'Công ty này chưa liên kết với không gian làm việc nào.',
    'companies.refused.workspaceHeader':
      'Lệnh gọi nêu một không gian làm việc mà Pacioli không đọc được.',
    'companies.refused.workspaceNotSaved':
      'Pacioli chưa ghi được không gian làm việc. Hãy thử lại sau ít phút.',
    'companies.refused.agentKeyInEnv':
      'Mã agent của công ty chính được đặt trong PACIOLI_AGENT_TOOL_TOKEN, trong môi trường dùng để khởi động Pacioli, không nằm trong thư mục dữ liệu, nên không thay ở đây được. Hãy đổi ở đó rồi khởi động lại Pacioli.',
    'companies.refused.ownerActNotRecorded':
      'Việc này đã được thực hiện, nhưng Pacioli không ghi được vào nhật ký của chủ sở hữu. Hãy tải lại trang Công ty để xem tình trạng; nếu mã agent đã được thay, Xem mã agent sẽ cho bạn mã mới.',
    'companies.refused.workspaceRequired':
      'Công ty này đã liên kết với một không gian làm việc, nhưng lệnh gọi không nêu không gian làm việc nào.',
    'companies.refused.workspaceMismatch':
      'Công ty này đã liên kết với một không gian làm việc khác.',
    'action.confirm': 'XÁC NHẬN ĐƠN',
    'doc.confirmBudget':
      'Duyệt thì ngân sách này thành chính thức đúng như hiển thị. Không ghi sổ gì.',
    'doc.confirm':
      'Duyệt thì đơn mua hàng này được xác nhận đúng như hiển thị. Không ghi sổ gì.',
    'list.actionFilter': 'Thao tác',
    'list.action.all': 'Mọi thao tác',
    'list.action.submit': 'Ghi sổ',
    'list.action.cancel': 'Hủy',
    'list.action.confirm': 'Xác nhận đơn',
    'confirm.title': 'Duyệt xác nhận {name}',
    'confirm.expected': 'Dự kiến {date}',
    'confirm.rate': '{currency} theo tỷ giá {rate} (tỷ giá của đơn)',
    'confirm.col.unit': 'Đơn vị',
    'confirm.taxRow': 'Thuế {account} ({rate}%)',
    'confirm.taxRowNoRate': 'Thuế {account}',
    'confirm.total': 'Tổng {currency}',
    'confirm.company.above':
      'Quy ra {currency}: {total}, vượt ngưỡng phê duyệt {threshold}.',
    'confirm.company.notAbove':
      'Quy ra {currency}: {total}, hiện không vượt ngưỡng phê duyệt {threshold}: không cần phê duyệt nữa.',
    'confirm.company.noThreshold':
      'Quy ra {currency}: {total}. Hiện chưa đặt ngưỡng phê duyệt.',
    'confirm.company.unknown':
      'Chưa biết tổng quy ra {currency} (đơn ngoại tệ chưa có tỷ giá).',
    'confirm.postsNothing':
      'Xác nhận đơn không ghi sổ gì: không phát sinh bút toán, bây giờ hay khi xác nhận.',
    'settings.threshold.title': 'Phê duyệt đơn mua hàng',
    'settings.threshold.what':
      'Đơn mua hàng có tổng quy ra tiền công ty vượt số tiền này chỉ được xác nhận sau khi có người duyệt. Tác tử không thể thay đổi.',
    'settings.threshold.state': 'Phê duyệt: {state}',
    'settings.threshold.none': 'tắt (không đơn nào cần)',
    'settings.threshold.zero': 'mọi đơn mua hàng có tổng dương',
    'settings.threshold.above': 'đơn mua hàng trên {amount}',
    'settings.threshold.amount': 'Số tiền ({currency})',
    'settings.threshold.zeroHelp':
      '0 nghĩa là mọi đơn mua hàng có tổng dương đều cần phê duyệt. Xóa ngưỡng để không đơn nào cần.',
    'settings.threshold.badAmount':
      'Số tiền từ 0 trở lên, tối đa 6 chữ số thập phân.',
    'settings.threshold.set': 'Đặt ngưỡng',
    'settings.threshold.clear': 'Xóa ngưỡng',
    'settings.threshold.changed': 'Phê duyệt nay là {state} (ghi nhận {id}).',
    'settings.threshold.confirmSet': 'Đặt ngưỡng phê duyệt: {state}?',
    'settings.threshold.confirmClear': 'Xóa ngưỡng phê duyệt?',
    'settings.threshold.confirmWhat':
      'Áp dụng cho mọi đơn mua hàng xác nhận từ nay; đơn đã xác nhận giữ nguyên phê duyệt.',
    'orders.signOff.needed': 'Cần phê duyệt',
    'orders.signOff.approval': 'Phê duyệt: {status}.',
    'orders.signOff.none':
      'Cần người duyệt trước khi xác nhận; chưa có yêu cầu nào.',
    'orders.signOff.used': 'Đã xác nhận theo phê duyệt',
    'orders.refusal.SIGN_OFF_NOT_NEEDED':
      'Đơn mua hàng này không cần phê duyệt: tổng quy ra tiền công ty không vượt ngưỡng (hoặc chưa đặt ngưỡng). Có thể xác nhận không cần phê duyệt.',
    'orders.refusal.APPROVAL_REQUIRED':
      'Xác nhận đơn mua hàng này cần người duyệt trước: tổng vượt ngưỡng phê duyệt.',
    'orders.refusal.AMEND_NEEDS_SIGNOFF':
      'Thay đổi này cần phê duyệt mới: đơn đã xác nhận có phê duyệt chỉ được giảm, đơn không có phê duyệt không được vượt ngưỡng. Chưa thay đổi gì; hãy đặt phần còn lại bằng đơn mua hàng khác.',
    'orders.refusal.RATE_REQUIRED':
      'Đơn mua hàng này bằng ngoại tệ và chưa có tỷ giá: hãy đặt tỷ giá để so tổng với ngưỡng phê duyệt.',
    'dims.costCenter': 'Trung tâm chi phí: {name}',
    'dims.project': 'Dự án: {name}',
    'dims.donorRestriction': 'Hạn chế của nhà tài trợ: {name}',
    'dims.purpose.member-goods': 'Cho thành viên: cung ứng sản phẩm',
    'dims.purpose.member-services': 'Cho thành viên: cung ứng dịch vụ',
    'dims.purpose.member-produce': 'Cho thành viên: bảo quản, chế biến hoặc tiêu thụ sản phẩm của họ',
    'dims.purpose.member-brokering': 'Cho thành viên: môi giới',
    'dims.purpose.member-loan': 'Cho thành viên: cho vay nội bộ',
    'dims.purpose.others': 'Cho giao dịch với bên ngoài',
    'dims.purpose.fund': 'Cho quỹ chung không chia',
    'nav.dimensions': 'Trung tâm chi phí & dự án',
    'dims.title': 'Trung tâm chi phí và dự án',
    'dims.intro':
      'Các trung tâm chi phí và dự án mà một dòng có thể dùng. Tác tử tạo và sửa bằng công cụ của mình, có ghi nhận; trang này chỉ đọc.',
    'dims.costCenters': 'Trung tâm chi phí',
    'dims.leavesOnly':
      'Một dòng chỉ dùng trung tâm chi phí không phải nhóm và không bị tắt: nhóm chứa các trung tâm khác.',
    'dims.noCostCenters': 'Chưa có trung tâm chi phí.',
    'dims.group': 'nhóm',
    'dims.disabled': 'đã tắt',
    'dims.projects': 'Dự án',
    'dims.noProjects': 'Chưa có dự án.',
    'dims.col.project': 'Dự án',
    'dims.col.party': 'Đối tác',
    'dims.col.status': 'Trạng thái',
    'dims.col.income': 'Thu nhập',
    'dims.col.cost': 'Chi phí',
    'dims.ytd': 'Từ đầu năm đến nay, {from} – {to}',
    'dims.toPl': 'Lãi lỗ theo trung tâm chi phí',
    'dims.unassigned':
      'Chưa gán trung tâm chi phí: thu nhập {income} · chi phí {cost}',
    'dims.open': 'đang mở',
    'dims.closed': 'đã đóng',
    'cashiers.refused.tokenInvalid':
      'Mã đăng nhập thu ngân này không dùng được: đã bị thu hồi, không rõ, hoặc thuộc công ty chưa mở. Hãy xin người duyệt mã mới.',
    'cashiers.refused.notAllowed':
      'Mã thu ngân chỉ dùng cho quầy thu ngân; việc này cần mã người duyệt.',
    'cashiers.refused.fields':
      'Hãy nhập họ tên thu ngân: tối đa 140 ký tự, không có ký tự điều khiển.',
    'cashiers.refused.approverFields': 'Thao tác cần tên của bạn và lý do.',
    'cashiers.refused.notFound': 'Không có thu ngân này.',
    'cashiers.refused.revoked': 'Mã đăng nhập của thu ngân này đã bị thu hồi.',
    'cashiers.refused.noId': 'Không tìm được mã thu ngân trống; hãy thử lại.',
    'draft.col.costCenter': 'Trung tâm chi phí (không bắt buộc)',
    'draft.col.project': 'Dự án (không bắt buộc)',
    'draft.dims.costCenterDefault':
      'Mặc định (của mặt hàng hoặc tài khoản, nếu có)',
    'draft.dims.projectNone': 'Không có',
    'draft.dims.componentHelp': 'Bắt buộc khi dòng này chi từ quỹ dự phòng.',
    'draft.dims.componentsNoneYet': 'Chưa có hạng mục nào. Hãy nhờ agent của bạn thêm các hạng mục của quỹ dự phòng, ví dụ “Thay mái”.',
    'draft.issue.itemTwice':
      'Mặt hàng này đã có ở dòng {n}, cùng trung tâm chi phí và dự án: hãy gộp hai dòng, hoặc chọn cho dòng này trung tâm chi phí hay dự án khác.',
    'dims.refused.group':
      'Trung tâm chi phí này là một nhóm: hãy chọn một trung tâm bên dưới nó.',
    'dims.refused.disabled': 'Trung tâm chi phí này đã bị tắt.',
    'dims.refused.projectClosed': 'Dự án này đã đóng.',
    'dims.refused.projectDisabled': 'Dự án này đã bị tắt.',
    'dims.refused.balanceSheet':
      'Trung tâm chi phí hoặc dự án chỉ dùng cho dòng doanh thu hoặc chi phí; tài khoản của dòng này không phải.',
    // issue 104 P2 (core2 r178): COMPONENT_REQUIRED, at the line's Component.
    'dims.refused.componentRequired': 'Dòng này chi từ quỹ dự phòng, nên phải chọn hạng mục, ví dụ “Thay mái”. Hãy chọn ở ô Hạng mục, hoặc nhờ agent của bạn thêm hạng mục mới.',
    'dims.refused.inUse':
      'Trung tâm chi phí hoặc dự án này đang được dùng, nên không thể thay đổi theo cách đó.',
    'dims.refused.unknown': 'Không có trung tâm chi phí này.',
    'dims.refused.projectUnknown': 'Không có dự án này.',
    'dims.refused.defaultUnknown':
      'Trung tâm chi phí mặc định đã chọn không tồn tại.',
    'dims.refused.defaultGroup':
      'Trung tâm chi phí mặc định không thể là một nhóm: hãy chọn một trung tâm bên dưới nó.',
    'dims.refused.defaultDisabled':
      'Trung tâm chi phí mặc định không thể là một trung tâm đã bị tắt.',
    'pl.groupBy': 'Cột',
    'pl.groupBy.none': 'Theo kỳ',
    'pl.groupBy.costCenter': 'Theo trung tâm chi phí',
    'pl.groupBy.project': 'Theo dự án',
    'pl.unassigned': 'Chưa gán',
    'pl.groupedNote.costCenter':
      'Mỗi trung tâm chi phí có trong khoảng ngày này một cột, sau đó là Chưa gán (các dòng không có), rồi đến tổng. Số liệu của một nhóm: chọn Theo kỳ và lọc theo nhóm đó.',
    'pl.groupedNote.project':
      'Mỗi dự án có trong khoảng ngày này một cột, sau đó là Chưa gán (các dòng không có), rồi đến tổng.',
    'report.costCenter': 'Trung tâm chi phí',
    'report.project': 'Dự án',
    'hoa.draft.col.project': 'Hạng mục',
    'hoa.draft.dims.projectNone': 'Không có',
    'hoa.dims.project': 'Hạng mục: {name}',
    'hoa.report.project': 'Hạng mục',
    'hoa.ledger.filter.project': 'hạng mục {name}',
    'fundTransfer.title': 'Chuyển quỹ',
    'fundTransfer.moves': 'Chuyển {amount} từ {from} sang {to}. Không có khoản chi nào.',
    'report.dimAll': 'Tất cả',
    'report.dimNone': 'Chưa gán',
    'report.groupBy': 'Cộng theo',
    'report.groupBy.none': 'Không',
    'report.groupBy.costCenter': 'Trung tâm chi phí',
    'report.groupBy.project': 'Dự án',
    'signin.cashier':
      'Đây là mã đăng nhập của thu ngân: bạn chỉ thấy quầy thu ngân, dưới tên của mình.',
    'app.signedInAsCashier': 'Thu ngân: {name}',
    'nav.tillCashiers': 'Thu ngân',
    'nav.cardClearing': 'Tiền thẻ đang chờ',
    'cashiers.title': 'Thu ngân',
    'cashiers.intro':
      'Mỗi thu ngân đăng nhập vào quầy bằng mã riêng. Mã này chỉ mở quầy thu ngân: không phê duyệt, không sổ sách. Bạn có thể thu hồi bất cứ lúc nào.',
    'cashiers.list': 'Thu ngân của công ty này',
    'cashiers.none':
      'Chưa có thu ngân nào. Khi chưa thêm, quầy chỉ mở bằng mã đăng nhập của bạn.',
    'cashiers.count.other': '{count} thu ngân',
    'cashiers.col.name': 'Thu ngân',
    'cashiers.col.made': 'Ngày thêm',
    'cashiers.col.state': 'Mã đăng nhập',
    'cashiers.madeBy': '{at}, bởi {by}',
    'cashiers.active': 'Đang dùng',
    'cashiers.revokedAt': 'Đã thu hồi {at} bởi {by}: {reason}',
    'cashiers.revoke': 'Thu hồi',
    'cashiers.revokeTitle': 'Thu hồi mã đăng nhập của {name}?',
    'cashiers.revokeWhat':
      'Từ thao tác tiếp theo, quầy sẽ từ chối mã này. Không thể hoàn tác: muốn cho họ quay lại, hãy thêm lại với mã mới.',
    'cashiers.revoked': 'Đã thu hồi mã đăng nhập của {name}.',
    'cashiers.added': 'Đã thêm {name}.',
    'cashiers.reasonRequired': 'Hãy ghi lý do.',
    'cashiers.new.title': 'Thêm thu ngân',
    'cashiers.new.intro':
      'Bạn nhận mã đăng nhập của họ một lần, ngay sau đó. Hãy tự tay đưa cho họ; Pacioli không bao giờ hiện lại.',
    'cashiers.new.name': 'Họ và tên thu ngân',
    'cashiers.new.nameRequired': 'Hãy nhập tên thu ngân.',
    'cashiers.new.nameBad': 'Dùng từ 1 đến 140 ký tự, trên một dòng.',
    'cashiers.new.send': 'Thêm thu ngân',
    'cashiers.made.title': 'Mã đăng nhập của {name}',
    'cashiers.made.once':
      'Đây là lần duy nhất mã được hiện. Hãy sao chép ngay và đưa cho thu ngân.',
    'cashiers.made.token': 'Mã đăng nhập của thu ngân',
    'cashiers.made.tokenHelp':
      'Ai có mã này đều dùng được quầy với tư cách thu ngân này. Nếu bị mất, hãy thu hồi và thêm lại.',
    'cashiers.made.done': 'Tôi đã lưu',
    'till.refusal.SESSION_NOT_YOURS':
      'Ca này do một thu ngân khác mở: chỉ người đó mới làm việc được trong ca.',
    'till.refusal.SESSION_NOT_YOURS_OWNER':
      'Ca này do chủ mở: thu ngân chỉ làm việc trong ca do chính mình mở. Hãy nhờ chủ đóng ca và duyệt việc đóng ca, rồi mở ca của bạn.',
    'till.refusal.SESSION_NOT_YOURS_OWNER_VIEW':
      'Ca này do chủ mở: thu ngân chỉ xem được các ca do chính mình mở.',
    'till.refusal.NOT_A_TILL_SALE':
      'Đây không phải là đơn bán tại quầy: thu ngân chỉ in được biên nhận của ca do chính mình mở.',
    'till.refusal.SESSION_CASHIER_ONLY':
      'Đây là ca của thu ngân: người phê duyệt có thể đóng hoặc hủy ca, nhưng không thể bán hàng hay nhận trả hàng trong ca.',
    'cashiers.someone': 'một thu ngân',
    'own.draftedByCashier':
      'Do {name} lập tại quầy, bằng đăng nhập thu ngân của họ',
    'own.draftedAtTill': 'thu ngân lập tại quầy',
    'own.countedForCashier':
      '{counted} kiểm đếm và đóng ca, cho thu ngân {name}',
    'own.countedForCashierAsked':
      '{counted} kiểm đếm và đóng ca, cho thu ngân {name}; {second} xin duyệt lại',
    'own.draftedAtTillByTwo':
      '{name} đóng ca tại quầy, {second} yêu cầu phê duyệt lại',
    'own.draftedAtTillBy': 'Do {name} lập tại quầy',
    'till.signInMark': 'đăng nhập thu ngân',
    'till.cashierOnly':
      '{name} đã mở ca này bằng đăng nhập thu ngân của họ: chỉ người đó mới bán hàng hay nhận trả hàng trong ca. Bạn có thể đóng ca, hoặc hủy một lần bán trong ca.',
    'till.sessions.introCashier':
      'Các ca bạn đã mở bằng đăng nhập của mình, mới nhất trước: mỗi ca từ lúc mở đến lúc đóng, rồi quyết định của người phê duyệt.',
    // #71 S2-6, S4-1 (ui r91 U1): the Menu, the account menu, tab titles.
    'app.menu': 'Menu',
    'app.sections': 'Các mục',
    'app.accountOf': 'Tài khoản: {name}',
    'app.preferences': 'Ngôn ngữ và giao diện',
    'page.document': 'Chứng từ',
    // #71 (ui r94): the sidebar's groups, Hide, the panel's Close, the role.
    'nav.group.trading': 'Kinh doanh',
    // Task vn12 piece 7: an owner's menu, without a chart of accounts.
    'nav.accountant': 'Dành cho kế toán',
    'accountant.intro': 'Các trang có số hiệu tài khoản, dành cho người kiểm tra sổ sách của bạn.',
    'nav.books': 'Sổ và biểu mẫu',
    'nav.tax': 'Thuế',
    'nav.group.booksTax': 'Sổ sách và thuế',
    'nav.about.schedules': 'Chi phí và doanh thu phân bổ qua nhiều tháng.',
    'nav.about.stockTie': 'Giá trị hàng tồn kho đối chiếu với các tài khoản kho.',
    'nav.about.rnb': 'Hàng đã nhận nhưng chưa có hóa đơn.',
    'nav.group.books': 'Sổ sách',
    'nav.group.manage': 'Quản lý',
    // G3 S6 (D3): Reports' and Lists' own pages: intros, headings, one line per link.
    'reports.intro':
      'Báo cáo tài chính, sổ sách, tờ khai thuế và biểu mẫu, mỗi loại một trang riêng.',
    'lists.intro':
      'Bảng giá, liên hệ, mẫu thuế và các danh mục khác mà chứng từ của bạn dùng.',
    'nav.part.statements': 'Báo cáo tài chính',
    'nav.part.ledgers': 'Sổ sách',
    'nav.part.tax': 'Tờ khai thuế và biểu mẫu',
    'nav.part.planning': 'Kế hoạch',
    'nav.part.giving': 'Quyên góp và tài trợ',
    'nav.part.people': 'Khách hàng và nhà cung cấp',
    'nav.part.selling': 'Bán hàng',
    'nav.part.accounts': 'Tài khoản và thuế',
    'nav.part.association': 'Hiệp hội',
    'nav.part.cooperative': 'Hợp tác xã',
    // task set5 (issue 147): the registers' pages under Lists.
    'nav.part.sCorporation': 'Công ty S',
    'nav.part.partnership': 'Công ty hợp danh',
    'nav.shareholders': 'Cổ đông',
    'nav.about.shareholders': 'Ai nắm giữ cổ phần của công ty và mọi thay đổi.',
    'nav.partners': 'Thành viên',
    'nav.about.partners':
      'Các thành viên, phần lãi và lỗ của từng người và mọi thay đổi.',
    'shareholders.intro':
      'Ai nắm giữ cổ phần của công ty vào bất kỳ ngày nào, và mọi thay đổi.',
    'shareholders.notSCorp':
      'Công ty này không phải là công ty S nên không có sổ cổ đông. Loại hình doanh nghiệp nằm trong Cài đặt.',
    'shareholders.notSCorpApprover':
      'Công ty này không phải là công ty S nên không có sổ cổ đông. Chủ doanh nghiệp đặt loại hình doanh nghiệp trong Cài đặt.',
    'shareholders.aaaLink': 'AAA đầu năm trong Cài đặt',
    'partners.intro':
      'Các thành viên của công ty hợp danh, mỗi người với phần lãi và phần lỗ của mình kể từ ngày một thay đổi có hiệu lực. Mẫu 1065 và K-1 của từng thành viên chia năm theo các tỷ lệ này.',
    'partners.notPartnership':
      'Công ty này không phải là công ty hợp danh nên không có sổ thành viên. Loại hình doanh nghiệp nằm trong Cài đặt.',
    'partners.notPartnershipApprover':
      'Công ty này không phải là công ty hợp danh nên không có sổ thành viên. Chủ doanh nghiệp đặt loại hình doanh nghiệp trong Cài đặt.',
    'partners.allocLink':
      'Chia năm khi tỷ lệ lãi, lỗ thay đổi, trong Cài đặt',
    'partners.ownerOnly':
      'Chỉ chủ sở hữu ghi nhận các thành viên và tỷ lệ của họ, mỗi lần kèm lý do, và mỗi thay đổi đều có trong nhật ký.',
    'settings.owners.andMore.other': 'và còn {count} nữa',
    'distChecks.wages.pageLink': 'trang Cổ đông',
    'f1065.check.recordPage': 'Ghi nhận trên trang Thành viên',
    'f1065.refused.recordPartnersPage':
      'Ghi nhận các thành viên trên trang Thành viên',
    'nav.part.imports': 'Nhập dữ liệu',
    'nav.about.household': 'Thu, chi và thuế trong năm của hộ kinh doanh.',
    'nav.about.profitAndLoss': 'Doanh thu, chi phí và lợi nhuận trong kỳ.',
    'nav.about.balanceSheet':
      'Tài sản và nợ phải trả của công ty tại một ngày.',
    'nav.about.cashFlow': 'Tiền đến từ đâu và đi về đâu.',
    'nav.about.changesInEquity': 'Vốn chủ sở hữu thay đổi thế nào trong kỳ.',
    'nav.about.trialBalance': 'Số dư từng tài khoản, bên Nợ cạnh bên Có.',
    'nav.about.generalLedger': 'Mọi bút toán, theo tài khoản và ngày.',
    'nav.about.accountingBooks': 'Các sổ kế toán theo quy định phải mở.',
    'nav.about.statutoryForms':
      'Các mẫu báo cáo theo quy định, lập từ sổ sách.',
    'nav.about.vat': 'Hàng bán và hàng mua cùng thuế GTGT, theo hóa đơn.',
    'nav.about.revenueTax': 'Thuế GTGT và thuế TNDN theo tỷ lệ % trên doanh thu, theo loại hoạt động.',
    'nav.about.vatReturn': 'Tờ khai thuế GTGT mẫu 01/GTGT, lập từ sổ sách.',
    'nav.about.gstF5': 'Tờ khai GST của Singapore, lập từ sổ sách.',
    'nav.about.pitReturn': 'Thuế thu nhập cá nhân đã khấu trừ.',
    'nav.about.citQuarters': 'Thuế TNDN tạm nộp theo từng quý.',
    'nav.about.citReturn': 'Tờ khai quyết toán thuế TNDN năm.',
    'nav.about.scheduleC':
      'Lãi hoặc lỗ của chủ doanh nghiệp tư nhân (Mẫu 1040).',
    'nav.about.form1120': 'Tờ khai thuế thu nhập của công ty C.',
    'nav.about.form1120s': 'Tờ khai thuế thu nhập của công ty S.',
    'nav.about.form1065': 'Tờ khai thu nhập của công ty hợp danh.',
    'nav.about.gst': 'Hóa đơn theo loại GST, kèm số thuế.',
    'nav.about.payrollTaxes': 'Thuế tiền lương ở Mỹ, xem trước từ sổ sách.',
    'nav.about.budgets': 'Từng ngân sách so với sổ sách, theo tháng.',
    'nav.about.projectComparison':
      'Các dự án đặt cạnh nhau, như một sự kiện qua từng năm.',
    'nav.about.donors': 'Khoản đóng góp theo nhà tài trợ, kèm thư xác nhận.',
    'nav.about.restrictions':
      'Khoản tặng có hạn chế về mục đích hay thời gian, và phần còn lại.',
    'nav.about.foundation':
      'Số quỹ phải phân phối, các khoản đầu tư và tài trợ.',
    'nav.about.prices': 'Hàng bán, bảng giá và đơn vị tính.',
    'nav.about.pricing': 'Chiết khấu theo quy tắc và mã giảm giá.',
    'nav.about.loyalty':
      'Khách hàng tích được gì và một điểm trị giá bao nhiêu.',
    'nav.about.taxTemplates': 'Thuế suất và tài khoản mà dòng hóa đơn dùng.',
    'nav.about.contacts': 'Khách hàng, nhà cung cấp và khách tiềm năng.',
    'nav.about.groupRefs':
      'Thiết lập đang trỏ tới tài khoản tổng hợp thay vì tài khoản chi tiết.',
    'nav.about.dimensions': 'Thẻ để lập báo cáo theo bộ phận hoặc dự án.',
    'nav.about.overdue': 'Hóa đơn quá hạn, theo khách hàng hoặc nhà cung cấp.',
    'nav.about.collections':
      'Gọi ai trong tuần này, và vì sao: hóa đơn quá hạn và sắp đến hạn, theo thứ tự.',
    'nav.about.units': 'Các căn của hiệp hội và chủ căn.',
    'nav.about.assessments': 'Cách hiệp hội thu phí các chủ căn.',
    'nav.about.delinquent': 'Các căn có phí quá hạn, nợ lâu nhất trước.',
    'nav.about.coopMembers': 'Các thành viên của hợp tác xã.',
    'nav.about.memberBusiness': 'Tỷ trọng giao dịch với thành viên.',
    'nav.about.incomeDistribution':
      'Thu nhập trong năm được phân phối thế nào.',
    'nav.about.csvImports':
      'Các mẫu ánh xạ CSV và những gì đã nhập với từng mẫu.',
    'app.hideMenu': 'Ẩn menu',
    'app.closeMenu': 'Đóng menu',
    'app.role.owner': 'Chủ sở hữu',
    'app.role.approver': 'Người duyệt',
    'app.role.cashier': 'Thu ngân',
    // #71 (task 71): Sales and Purchases; the waiting count (Approvals, Menu).
    'nav.sales': 'Bán hàng',
    'nav.purchases': 'Mua hàng',
    'nav.waiting': '{count} đang chờ',
    'app.menuWaiting': '{count} đang chờ phê duyệt',
    // #68 P2 (S1-1, S3-8, S3-11): các lệnh gọi bị từ chối của agent và mã agent.
    'agentAccess.reason.cashier_sign_ins':
      'Agent của bạn bị từ chối lúc {at}. Công ty này có thu ngân đăng nhập, nên từ nay agent cần mã của nó cả trên máy này.',
    'agentAccess.reason.person_sign_ins':
      'Agent của bạn bị từ chối lúc {at}. Công ty này có người duyệt hoặc người xem đăng nhập, nên từ nay agent cần mã của nó cả trên máy này.',
    'agentAccess.reason.approver_key':
      'Agent của bạn đã gửi mã người duyệt của bạn lúc {at}. Pacioli đã từ chối ở đây, nhưng ai giữ mã đó đều có thể duyệt. Hãy gỡ mã đó khỏi agent, đưa cho agent mã agent của nó, và thay mã người duyệt của bạn.',
    'agentAccess.reason.remote_bad_key':
      'Một agent trên máy khác bị từ chối lúc {at}: mã của nó bị thiếu hoặc sai.',
    'agentAccess.reason.no_key':
      'Một lệnh gọi đến Pacioli lúc {at} không kèm mã công ty. Vì bạn có nhiều công ty, mỗi agent cần mã của chính công ty mình, kể cả agent của công ty chính.',
    'agentAccess.reason.unknown_key':
      'Một lệnh gọi lúc {at} gửi một mã không thuộc công ty nào ở đây (mã cũ hoặc gõ sai).',
    'agentAccess.reason.archived_company':
      'Agent của {name} (đã lưu trữ) bị từ chối lúc {at}: công ty của nó đã được lưu trữ.',
    'agentAccess.reason.unopened_company':
      'Agent của {name} bị từ chối lúc {at}: thư mục của công ty đó không mở được (xem trang Công ty).',
    'agentAccess.short.cashier_sign_ins':
      'Không có mã agent: công ty này có thu ngân đăng nhập',
    'agentAccess.short.person_sign_ins':
      'Không có mã agent: công ty này có người duyệt hoặc người xem đăng nhập',
    'agentAccess.short.approver_key': 'Agent đã gửi mã người duyệt',
    'agentAccess.short.remote_bad_key': 'Từ máy khác: mã bị thiếu hoặc sai',
    'agentAccess.short.no_key': 'Không gửi mã công ty',
    'agentAccess.short.unknown_key': 'Mã không thuộc công ty nào',
    'agentAccess.short.archived_company': 'Mã của {name} (đã lưu trữ)',
    'agentAccess.short.unopened_company':
      'Mã của {name}, công ty có thư mục không mở được',
    // #83 (lead r101): mã của công ty và không gian làm việc RealTimeX.
    'agentAccess.reason.workspace_required':
      'Mã agent của công ty này được gửi lúc {at} mà không nêu không gian làm việc RealTimeX của nó, nên Pacioli đã từ chối. Nếu lúc đó agent của công ty này đang làm việc, thì nó đã quên nêu không gian làm việc: hãy bỏ qua cảnh báo này. Nếu không, có người khác đang giữ mã: hãy thay mã ở trang Công ty.',
    'agentAccess.reason.workspace_mismatch':
      'Mã agent của công ty này được gửi lúc {at} từ một không gian làm việc RealTimeX khác, nên Pacioli đã từ chối. Nếu bạn đã chuyển công ty này sang không gian làm việc mới, hãy bỏ liên kết không gian cũ ở trang Công ty. Nếu không, mã đang ở nơi không nên ở: trong RealTimeX, Cài đặt → Bí mật [Settings → Secrets], chỉ để mã cho không gian làm việc của công ty này, hoặc thay mã ở trang Công ty.',
    'agentAccess.reason.workspace_has_company':
      'Mã agent của công ty này được gửi lúc {at} từ một không gian làm việc RealTimeX đang giữ sổ của công ty khác, nên Pacioli đã từ chối: mỗi không gian làm việc chỉ giữ một công ty. Hãy cho công ty này một không gian làm việc riêng, và đặt mã agent của nó ở đó (trong RealTimeX, Cài đặt → Bí mật [Settings → Secrets]).',
    'agentAccess.short.workspace_required':
      'Không nêu không gian làm việc (công ty này đã có)',
    'agentAccess.short.workspace_mismatch': 'Từ một không gian làm việc khác',
    'agentAccess.short.workspace_has_company':
      'Từ không gian làm việc của công ty khác',
    'agentAccess.count.other': '{count} lệnh gọi bị từ chối kể từ {first}.',
    'agentAccess.do.connect': 'Kết nối agent của bạn',
    'agentAccess.do.connectAll': 'Kết nối các agent của bạn',
    'agentAccess.do.companies': 'Mở trang Công ty',
    'agentAccess.askOwner':
      'Chỉ chủ sở hữu bản cài đặt mới thay hoặc bỏ liên kết được mã agent của công ty này: hãy nhờ họ làm trên trang Công ty, rồi bấm Bỏ qua.',
    'agentAccess.askOwnerHasCompany':
      'Nếu bạn muốn chủ sở hữu liên kết công ty với một không gian làm việc mới, hãy nhờ họ trên trang Công ty.',
    'agentAccess.dismiss': 'Bỏ qua',
    'agentAccess.reason.approver_key_connected':
      'Agent của bạn giờ đã gửi mã agent của nó. Hãy thay mã người duyệt của bạn: ai giữ mã cũ vẫn có thể duyệt. Sau đó hãy bỏ qua cảnh báo này.',
    'agentAccess.dismissReplace':
      'Chỉ bỏ qua cảnh báo này sau khi bạn đã thay mã người duyệt.',
    'agentAccess.askOwnerKey.alert': 'Agent của bạn đã gửi mã người duyệt của bạn lúc {at}. Pacioli đã từ chối ở đây, nhưng ai giữ mã đó đều có thể duyệt. Hãy gỡ mã đó khỏi agent và đưa cho agent mã agent của nó. Sau đó hãy nhờ chủ sở hữu bản cài đặt cấp mã người duyệt mới (việc này làm từ lần đăng nhập công ty chính), rồi bỏ qua cảnh báo này.',
    'agentAccess.askOwnerKey.connected': 'Agent của bạn giờ đã gửi mã agent của nó. Hãy nhờ chủ sở hữu bản cài đặt cấp mã người duyệt mới: ai giữ mã cũ vẫn có thể duyệt. Sau đó hãy bỏ qua cảnh báo này.',
    'agentAccess.askOwnerKey.dismiss': 'Chỉ bỏ qua cảnh báo này sau khi chủ sở hữu bản cài đặt đã cấp cho bạn mã người duyệt mới.',
    'agentAccess.closedByNewKey': 'Đã đóng: sau lần này, Pacioli đã tạo mã người duyệt mới, nên mã đã gửi ở đây không còn dùng được.',
    'agentAccess.dismissWorkspace':
      'Chỉ bỏ qua cảnh báo này khi mã agent của công ty này chỉ còn ở không gian làm việc của chính nó.',
    'agentAccess.dismissTitle': 'Bỏ qua cảnh báo này?',
    'agentAccess.dismissWhat':
      'Cảnh báo rời khỏi Trang chủ cho đến khi agent bị từ chối lần nữa. Các lệnh gọi bị từ chối vẫn được liệt kê trong Hoạt động của agent.',
    'agentAccess.details': 'Chi tiết',
    'agentAccess.howReplace': 'Cách thay mã người duyệt',
    'agentAccess.refusedTitle': 'Bị từ chối trước khi vào sổ sách',
    'agentAccess.refusedIntro':
      'Các lệnh gọi Pacioli đã từ chối vì mã của agent bị thiếu hoặc sai, hoặc được gửi từ sai không gian làm việc. Không có gì được lập nháp.',
    'agentAccess.col.what': 'Chuyện gì đã xảy ra',
    'agentAccess.col.times': 'Số lần',
    'agentKey.title': 'Kết nối agent của bạn',
    'agentKey.intro':
      'Agent của bạn lập nháp sổ sách của {name} bằng mã riêng của nó, mã agent. Với mã này agent không duyệt được gì. Không bao giờ đưa cho nó mã người duyệt của bạn.',
    'agentKey.inUse': 'Lần cuối agent của bạn gửi mã của nó lúc {at}.',
    'agentKey.notSeen': 'Pacioli chưa thấy agent của bạn gửi mã của nó.',
    'agentKey.connected':
      'Đã kết nối: agent của bạn đã gửi mã của nó lúc {at}.',
    'agentKey.connectedReplace':
      'Đã kết nối: agent của bạn đã gửi mã của nó lúc {at}. Giờ hãy thay mã người duyệt của bạn.',
    'agentKey.connectedAskOwner': 'Đã kết nối: agent của bạn đã gửi mã của nó lúc {at}. Giờ hãy nhờ chủ sở hữu bản cài đặt cấp mã người duyệt mới.',
    'agentKey.key': 'Mã agent',
    'agentKey.keyWhat':
      'Hiện mã để sao chép cho agent của bạn. Mỗi lần hiện đều được ghi lại, kèm tên và lý do của bạn.',
    'agentKey.show': 'Hiện mã agent',
    'agentKey.hide': 'Ẩn mã',
    'agentKey.shownAgain':
      'Đang hiện, chỉ trên trang này. Bạn có thể hiện lại ở đây; mỗi lần đều được ghi lại.',
    'agentKey.where': 'Đặt mã ở đâu',
    'agentKey.where.own':
      'Agent của riêng bạn gửi mã kèm mỗi lệnh gọi, trong header này:',
    'agentKey.where.realtimex':
      'Trong RealTimeX: lưu mã trong mục bí mật (secrets) của RealTimeX, rồi đưa cho agent tên của mục đó.',
    'agentKey.where.fileQ': 'Mã nằm ở đâu trên máy này?',
    'agentKey.where.file':
      'Trong tệp agent.token, ở thư mục dữ liệu của Pacioli, cạnh tệp approver.token.',
    'agentKey.never':
      'Không bao giờ dán mã vào cuộc trò chuyện, và không bao giờ đưa cho agent mã người duyệt của bạn.',
    'agentKey.confirm.title': 'Hiện mã agent?',
    'agentKey.confirm.what':
      'Mã chỉ hiện trên trang này. Ai có mã thì lập nháp được cho {name}, nhưng không duyệt được. Lần hiện được ghi lại kèm tên và lý do của bạn, không bao giờ kèm mã.',
    'agentKey.confirm.send': 'Hiện mã',
    'cashiers.agent.willNeed':
      'Đây là thu ngân đầu tiên: khi họ đã có, agent của bạn cũng cần mã riêng của nó trên máy này. Bạn kết nối agent ở bước tiếp theo.',
    'cashiers.agent.keyInUse':
      'Agent của bạn đã gửi mã của nó: không có gì thay đổi với nó.',
    'cashiers.agent.stepTitle': 'Tiếp theo: kết nối agent của bạn',
    'cashiers.agent.now':
      'Từ nay agent của bạn cần mã agent của công ty này cả trên máy này. Không có mã, các lệnh gọi của nó bị từ chối.',
    'companies.agentKey': 'Xem mã agent',
    'companies.revealedAgent': 'Mã agent của {name}',
    'companies.act.title.agentKey': 'Xem mã agent của {name}',
    'companies.act.what.agentKey':
      'Mã agent chỉ hiện trên trang này, để bạn đưa cho agent của {name}. Với mã này agent lập nháp được nhưng không duyệt được. Bạn có thể hiện lại; mỗi lần đều được ghi lại.',
    'companies.act.send.agentKey': 'Hiện mã',
    'companies.col.workspace': 'Không gian làm việc RealTimeX',
    'companies.workspace.sinceFirstCall':
      'Liên kết lúc {at}, bởi lệnh gọi đầu tiên của agent nêu không gian này',
    'companies.workspace.sinceOwner': 'Liên kết lúc {at}, do bạn',
    'companies.workspace.none':
      'Chưa liên kết: lệnh gọi đầu tiên của agent có nêu một không gian làm việc sẽ liên kết công ty với không gian đó. Skill của Pacioli nêu không gian mà nó gọi từ đó.',
    'companies.workspace.how':
      'Mã agent của mỗi công ty chỉ dùng được từ một không gian làm việc RealTimeX: không gian bạn liên kết, hoặc không gian mà lệnh gọi đầu tiên của agent nêu ra (skill của Pacioli nêu không gian mà nó gọi từ đó). Lệnh gọi không nêu không gian làm việc thì không liên kết gì. Mỗi không gian làm việc giữ sổ sách của một công ty.',
    'companies.workspace.oneCompany':
      'Khi chỉ có một công ty và không có thu ngân, Pacioli trả lời các lệnh gọi trên máy này mà không cần mã, nên liên kết chưa chặn được ai cho đến khi bạn thêm công ty hoặc thu ngân.',
    'companies.workspace.refused.workspace_mismatch':
      'Mã agent của công ty này được gửi từ một không gian làm việc khác, lần gần nhất lúc {at}.',
    'companies.workspace.refused.workspace_has_company':
      'Mã agent của công ty này được gửi từ không gian làm việc giữ sổ sách của công ty khác, lần gần nhất lúc {at}.',
    'companies.workspace.refused.workspace_required':
      'Mã agent của công ty này được gửi mà không nêu không gian làm việc, lần gần nhất lúc {at}.',
    'companies.workspace.slug': 'Slug của không gian làm việc',
    'companies.workspace.slugHelp':
      'Mã của nó trong RealTimeX: chữ cái, chữ số, dấu chấm, gạch ngang hoặc gạch dưới, tối đa 100 ký tự. Không gian làm việc tạo từ mẫu của Pacioli ghi nó trong BOOKS.md; nếu không, hãy hỏi agent trong không gian đó slug của nó.',
    'companies.workspace.slugRequired':
      'Hãy nhập slug của không gian làm việc.',
    'companies.replaceKey': 'Thay mã agent',
    'companies.unlink': 'Bỏ liên kết',
    'companies.link': 'Liên kết với không gian làm việc',
    'companies.act.title.replaceKey': 'Thay mã agent của {name}',
    'companies.act.what.replaceKey':
      '{name} nhận mã agent mới, hiện ngay bây giờ; bạn có thể hiện lại ở đây, và mỗi lần đều được ghi lại. Mã cũ bị từ chối từ lệnh gọi tiếp theo, dù nó ở đâu. Liên kết không gian làm việc vẫn giữ. Được ghi vào nhật ký của bạn.',
    'companies.act.what.replaceKeyUnlinked':
      '{name} nhận mã agent mới, hiện ngay bây giờ; bạn có thể hiện lại ở đây, và mỗi lần đều được ghi lại. Mã cũ bị từ chối từ lệnh gọi tiếp theo, dù nó ở đâu. Công ty chưa liên kết với không gian làm việc nào. Được ghi vào nhật ký của bạn.',
    'companies.act.then.replaceKey':
      'Sau đó, hãy đặt mã mới vào secret của không gian làm việc {slug} trong RealTimeX (Cài đặt → Bí mật [Settings → Secrets]), thay cho mã cũ.',
    'companies.act.then.replaceKeyUnlinked':
      'Sau đó, hãy đặt mã mới vào secret của không gian làm việc của agent trong RealTimeX (Cài đặt → Bí mật [Settings → Secrets]), thay cho mã cũ.',
    'companies.act.send.replaceKey': 'Thay mã',
    'companies.act.title.unlink': 'Bỏ liên kết {name} khỏi {slug}',
    'companies.act.what.unlink':
      '{name} không còn liên kết với không gian làm việc {slug} và nhận mã agent mới, nên không gian cũ không dùng được nữa. Mã mới hiện ngay bây giờ; bạn có thể hiện lại ở đây, và mỗi lần đều được ghi lại. Được ghi vào nhật ký của bạn.',
    'companies.act.then.unlink':
      'Sau đó, hãy đặt mã mới vào secret của không gian làm việc giữ sổ sách của {name} từ nay (RealTimeX, Cài đặt → Bí mật [Settings → Secrets]), và xoá secret của không gian cũ.',
    'companies.act.send.unlink': 'Bỏ liên kết',
    'companies.act.title.link': 'Liên kết {name} với không gian làm việc',
    'companies.act.what.link':
      'Mã agent của {name} sẽ chỉ dùng được từ không gian làm việc này, ngay cả trước lệnh gọi đầu tiên của agent nêu không gian này. Mã giữ nguyên. Được ghi vào nhật ký của bạn.',
    'companies.act.send.link': 'Liên kết',
    'companies.done.linked':
      '{name} đã được liên kết với không gian làm việc {slug}.',
    'companies.done.unlinked':
      '{name} đã bỏ liên kết khỏi không gian làm việc {slug}. Mã agent mới ở bên dưới.',
    'companies.done.unlinkedKeyKept':
      '{name} đã bỏ liên kết khỏi không gian làm việc {slug}, nhưng mã agent được đặt trong PACIOLI_AGENT_TOOL_TOKEN ở nơi khởi động Pacioli nên vẫn được giữ: lệnh gọi tiếp theo từ không gian đó sẽ liên kết lại. Hãy liên kết không gian mới ngay. Sau đó đặt mã mới trong PACIOLI_AGENT_TOOL_TOKEN, khởi động lại Pacioli và đặt mã đó vào secret của không gian mới.',
    'companies.done.unlinkStillLinked':
      'Mã agent của {name} đã được thay (ở bên dưới), nhưng Pacioli không gỡ được liên kết nên công ty vẫn liên kết với không gian làm việc {slug}. Hãy đặt mã mới vào secret của không gian đó, hoặc thử Bỏ liên kết lần nữa.',
    'companies.replaced.putIn':
      'Hãy đặt mã vào secret của không gian làm việc {slug} trong RealTimeX (Cài đặt → Bí mật [Settings → Secrets]): mục Login {item}, ở trường API key / Token, thay cho mã cũ, mã cũ không còn dùng được.',
    'companies.replaced.putInNew':
      'Hãy đặt mã vào secret của không gian làm việc sẽ giữ sổ sách công ty này (RealTimeX, Cài đặt → Bí mật [Settings → Secrets]): một mục Login {item}, mã ở trường API key / Token, chỉ dùng cho không gian đó. Mã cũ không còn dùng được.',
    'companies.workspace.refusedCount.other': '({count} lệnh gọi bị từ chối)',
    'companies.workspace.refusedSince.other':
      '({count} lệnh gọi bị từ chối kể từ {since})',
    'companies.workspace.refusedBefore.owner': 'Trước khi bạn liên kết:',
    'companies.workspace.refusedBefore.first_call': 'Trước khi được liên kết:',
    // tools r125 (follow-up S4 1): a tie's other refusals, after its line.
    'companies.workspace.refusedEarlier': 'Trước đó:',
    'companies.workspace.contest':
      'Chưa liên kết: công ty này và {others} cùng được đặt cho không gian làm việc {slug} từ cùng một thời điểm (thường do thư mục công ty bị sao chép), nên Pacioli không liên kết công ty nào và từ chối các lệnh gọi từ không gian làm việc đó. Hãy liên kết công ty giữ sổ sách ở đó; công ty còn lại cần một không gian làm việc riêng.',
    'agentAccess.other.refused':
      'Agent của {name} bị từ chối vì không gian làm việc.',
    // lead r113 (Product/UX's P4 look: S3, S4-1, S4-2, S4-3).
    'agentAccess.other.contest':
      '{names} cùng được đặt cho một không gian làm việc, {slug}, nên chưa công ty nào được liên kết.',
    'agentAccess.other.refusedBefore':
      'Agent của {name} bị từ chối vì không gian làm việc trước khi công ty được liên kết.',
    'agentAccess.reason.workspace_tied':
      'Mã agent của công ty này được gửi lúc {at} từ một không gian làm việc RealTimeX mà hai công ty ở đây cùng được đặt cho, nên Pacioli đã từ chối cho đến khi chủ sở hữu liên kết một trong hai công ty.',
    'agentAccess.askOwnerTied': 'Hãy nhờ chủ sở hữu trên trang Công ty.',
    // tools r116 (Product/UX on 99fbc137: the new S3, S4-2, S4-3).
    'agentAccess.reason.workspace_tied_settled':
      'Mã agent của công ty này được gửi lúc {at} từ một không gian làm việc RealTimeX mà hai công ty ở đây từng cùng được đặt cho, nên Pacioli đã từ chối. Từ {linkedAt}, công ty này được liên kết với không gian làm việc đó, vì là công ty duy nhất còn được đặt cho không gian này. Nếu agent của công ty đã hoạt động, hãy bỏ qua thông báo này.',
    'agentAccess.other.contestTwo':
      '{names} cùng được đặt cho một không gian làm việc, {slug}, nên cả hai đều chưa được liên kết.',
    // tools r116 (lead r116 (2)): a row's actions in one disclosure.
    'companies.actions': 'Thao tác',
    'companies.actionsFor': 'Thao tác cho {name}',
    'companies.workspace.contestRefusedOnce':
      '(1 lệnh gọi từ đó bị từ chối, lúc {since})',
    'agentAccess.short.workspace_tied':
      'Từ không gian làm việc mà hai công ty cùng được đặt cho',
    'companies.workspace.refused.workspace_tied':
      'Mã agent của công ty này được gửi từ không gian làm việc mà hai công ty cùng được đặt cho, lần gần nhất lúc {at}.',
    'companies.workspace.contestRefused.other':
      '({count} lệnh gọi từ đó bị từ chối kể từ {since})',
    'companies.workspace.sinceSettled.owner':
      'Liên kết lúc {at}, do bạn, vì là công ty duy nhất còn được đặt cho không gian này',
    'companies.workspace.sinceSettled.first_call':
      'Liên kết lúc {at}, vì là công ty duy nhất còn được đặt cho không gian này khi agent của công ty kia gọi từ một không gian khác',
    // tools r124 (lead r122 S3): a tie of two ended by an archive.
    'companies.act.what.archiveTied':
      'Khi đó {other} sẽ được liên kết với không gian làm việc {slug}, vì là công ty duy nhất còn được đặt cho đó.',
    'companies.workspace.sinceSettled.archive':
      'Liên kết lúc {at}, vì là công ty duy nhất còn được đặt cho không gian này sau khi bạn lưu trữ {other}',
    'companies.workspace.sinceSettled.archiveUnnamed':
      'Liên kết lúc {at}, vì là công ty duy nhất còn được đặt cho không gian này sau khi bạn lưu trữ công ty kia',
    'companies.act.what.linkTied':
      '{name} và {others} cùng được đặt cho không gian làm việc {slug}. Nếu liên kết {name} với {slug}, {others} sẽ cần một không gian làm việc riêng. Nếu liên kết {name} với một không gian khác, {others} sẽ được liên kết với {slug}, vì là công ty duy nhất còn được đặt cho đó.',
    'companies.done.linkSettled':
      '{name} giờ đã được liên kết với không gian làm việc {slug}, vì là công ty duy nhất còn được đặt cho đó.',
    'companies.refused.workspaceContested':
      'Hai công ty khác cùng được đặt cho không gian làm việc đó: hãy liên kết một trong hai với nó, hoặc cho công ty này một không gian khác.',
    'companies.agents.before':
      'Đây là công ty thứ hai của bạn: từ đó mỗi agent cần mã của chính công ty mình, kể cả agent của công ty chính. Bạn kết nối các agent ở bước tiếp theo.',
    'companies.agents.stepTitle': 'Kết nối các agent của bạn',
    'companies.agents.now':
      'Giờ bạn có nhiều công ty, nên mỗi agent cần mã của chính công ty mình, kể cả agent của công ty chính. Không có mã, các lệnh gọi của nó bị từ chối.',
    'companies.agents.showMain': 'Xem mã agent của công ty chính',
    'companies.agents.done': 'Xong',
    // Task 70 (#70 S2-1): the approvals inbox.
    'inbox.tab.waiting': 'Chờ bạn duyệt',
    'inbox.tab.waitingCount': 'Chờ bạn duyệt ({count})',
    'inbox.tab.decided': 'Đã quyết định',
    'inbox.filter.label': 'Hiển thị',
    'inbox.filter.all': 'Mọi yêu cầu đã quyết định',
    'inbox.reviewOldest': 'Xem yêu cầu cũ nhất',
    'inbox.loadError':
      'Không tải được các yêu cầu phê duyệt. Chưa có gì được quyết định hay ghi sổ.',
    'inbox.retry': 'Thử lại',
    'inbox.empty.waiting': 'Bạn đã xử lý hết.',
    'inbox.empty.waitingAction':
      'Không có yêu cầu nào thuộc thao tác này đang chờ bạn.',
    'inbox.empty.decided': 'Chưa có yêu cầu nào được quyết định.',
    'inbox.empty.decidedFilter':
      'Không có yêu cầu đã quyết định nào khớp bộ lọc này.',
    'inbox.toDecided': 'Xem các yêu cầu đã quyết định',
    'inbox.partiesMore': '{first} và {count} bên khác',
    'inbox.askedAt': 'Yêu cầu lúc {when}',
    // Task 70 v2 (Product/UX S2 on v1): the decision, then who made it.
    'inbox.approvedBy': 'Duyệt bởi {name}',
    'inbox.rejectedBy': 'Từ chối bởi {name}',
    'inbox.approvedByDelegate': 'Duyệt bởi Delegate',
    'inbox.rejectedByDelegate': 'Từ chối bởi Delegate',
    'inbox.replacedBy': 'đã yêu cầu lại thành {id}',
    'inbox.new': 'Tạo mới',
    'inbox.changedSingle':
      'Chứng từ này đã thay đổi sau yêu cầu. Phê duyệt sẽ bị từ chối; hãy yêu cầu agent gửi lại.',
    'inbox.notCovered':
      'Yêu cầu này không còn áp dụng cho chứng từ. Nếu duyệt sẽ bị từ chối; hãy đề nghị agent yêu cầu lại.',
    'inbox.atTill': 'tại quầy',
    'inbox.daysAgo.other': '{count} ngày trước',
    'inbox.posted': 'Đã ghi sổ {posted}/{documents}',
    'inbox.agentNote': 'Agent:',
    'inbox.tillSession': 'Đóng ca',
    'inbox.pager.waiting.other': '{count} yêu cầu đang chờ',
    'inbox.pager.decided.other': '{count} yêu cầu đã được quyết định',
    'inbox.n.SalesInvoice.other': '{count} hóa đơn bán hàng',
    'inbox.n.SalesInvoice.return.other': '{count} chứng từ hàng bán trả lại',
    'inbox.n.PurchaseInvoice.other': '{count} hóa đơn mua hàng',
    'inbox.n.PurchaseInvoice.return.other': '{count} chứng từ trả lại hàng mua',
    'inbox.n.Payment.other': '{count} khoản thu chi',
    'inbox.n.Payment.Receive.other': '{count} khoản thu tiền',
    'inbox.n.Payment.Pay.other': '{count} khoản chi tiền',
    'inbox.n.JournalEntry.other': '{count} bút toán',
    'inbox.n.Shipment.other': '{count} phiếu xuất kho bán hàng',
    'inbox.n.Shipment.return.other': '{count} phiếu nhập kho hàng bán trả lại',
    'inbox.n.PurchaseReceipt.other': '{count} phiếu nhập kho mua hàng',
    'inbox.n.PurchaseReceipt.return.other':
      '{count} phiếu xuất kho trả lại hàng mua',
    'inbox.n.StockMovement.other': '{count} phiếu kho',
    // #84 P2: times in the company's zone (zone.ts, format.ts when/zoned).
    'time.zoned': '{time} (giờ {zone})',
    'time.heading': '{heading} (giờ {zone})',
    'settings.zone.title': 'Múi giờ',
    'settings.zone.what':
      'Thời điểm trên các trang của công ty này (phê duyệt, lịch sử, quầy thu ngân, cảnh báo) hiển thị theo múi giờ này, bất kể trình duyệt đặt múi giờ nào. Ngày hạch toán và ngày đến hạn là ngày theo lịch: không thay đổi. Tác tử không thể thay đổi.',
    'settings.zone.source.set': 'Đã chọn cho công ty này.',
    'settings.zone.source.country': 'Múi giờ của quốc gia.',
    'settings.zone.source.fallback':
      'Dùng UTC cho đến khi bạn chọn: quốc gia của công ty có nhiều múi giờ, hoặc không có.',
    'settings.zone.field': 'Múi giờ (tên IANA)',
    'settings.zone.help':
      'Tên một địa danh như Asia/Ho_Chi_Minh hoặc America/New_York; danh sách sẽ gợi ý.',
    'settings.zone.set': 'Dùng múi giờ này',
    'settings.zone.useCountry': 'Dùng múi giờ của quốc gia',
    'settings.zone.badName': 'Nhập một múi giờ, ví dụ Asia/Ho_Chi_Minh.',
    'settings.zone.confirmSet': 'Hiển thị thời điểm của công ty theo {zone}?',
    'settings.zone.confirmCountry': 'Quay lại múi giờ của quốc gia?',
    'settings.zone.confirmWhat':
      'Từ nay mọi thời điểm trên các trang của công ty này hiển thị theo múi giờ đó, cho mọi người đăng nhập vào công ty. Thời điểm đã lưu và ngày theo lịch không thay đổi.',
    'settings.zone.changed':
      'Thời điểm nay hiển thị theo {zone}. Đã ghi nhận: {id}.',
    'settings.zone.change': 'Múi giờ: {from} → {to}',
    'settings.zone.fromCountry': '{zone}, của quốc gia',
    'settings.zone.fallbackWords': 'UTC (chưa chọn)',
    // ui r135 (Product/UX S3s, S4s on #84 P2).
    'settings.zone.source.fallbackSeveral':
      'Dùng UTC cho đến khi bạn chọn: {country} có nhiều múi giờ.',
    'settings.zone.source.fallbackNone':
      'Dùng UTC cho đến khi bạn chọn: {country} không có một múi giờ duy nhất.',
    'settings.zone.backToUtc': 'Quay lại UTC',
    'settings.zone.confirmUtc': 'Hiển thị lại thời điểm của công ty theo UTC?',
    'settings.zone.confirmUtcWhat':
      '{country} không có một múi giờ duy nhất, nên thời điểm hiển thị theo UTC cho đến khi bạn chọn.',
    'settings.zone.useComputer': 'Dùng {zone}, múi giờ của máy tính này',
    // ui r136 (Product/UX S3 1, S4 1): a name checked before the confirmation; a country with several zones.
    'settings.zone.confirmUtcWhatSeveral':
      '{country} có nhiều múi giờ, nên thời điểm hiển thị theo UTC cho đến khi bạn chọn.',
    'setup.timeZoneAskSeveral':
      '{country} có nhiều múi giờ. Chọn múi giờ của công ty (không bắt buộc): nếu không chọn, thời điểm hiển thị theo UTC cho đến khi bạn chọn trong Cài đặt.',
    'zone.unknown':
      'Pacioli không biết múi giờ “{name}”. Nhập tên thành phố đặt tên cho múi giờ (Hồ Chí Minh, New York) hoặc chọn trong danh sách.',
    'zone.offset':
      '“{name}” là độ lệch giờ, không phải một địa danh. Nhập tên thành phố đặt tên cho múi giờ (Hồ Chí Minh, New York) hoặc chọn trong danh sách.',
    'zone.est':
      '“{name}” là giờ Panama quanh năm, không đổi giờ mùa hè, không phải giờ miền Đông Hoa Kỳ. Với giờ miền Đông Hoa Kỳ, hãy nhập New York (America/New_York).',
    'zone.mst':
      '“{name}” là giờ Phoenix quanh năm, không đổi giờ mùa hè, không phải giờ miền núi Hoa Kỳ. Với giờ miền núi Hoa Kỳ, hãy nhập Denver (America/Denver).',
    'home.zone.fallbackSeveral':
      'Thời điểm trên các trang này đang theo UTC cho đến khi bạn chọn múi giờ của công ty: {country} có nhiều múi giờ.',
    'home.zone.fallbackNone':
      'Thời điểm trên các trang này đang theo UTC cho đến khi bạn chọn múi giờ của công ty: {country} không có một múi giờ duy nhất.',
    // ui r135 (S4 7): the log's other actions, in words.
    'settings.log.action.withdraw_shareholding': "Đã rút thông tin sở hữu cổ phần",
    'settings.log.action.withdraw_partner_shares': "Đã rút tỷ lệ góp của thành viên",
    'settings.log.action.name_distribution_entry': "Đã chỉ ra bút toán phân phối của năm: {name}",
    'settings.log.action.withdraw_distribution_entry': "Đã rút lại bút toán phân phối của năm: {name}",
    'settings.log.action.mark_cooperative_purposes': "Đã ghi mục đích của các dòng: {name}",
    'settings.log.action.withdraw_cooperative_purpose': "Đã rút lại mục đích của một dòng: {name}",
    'settings.log.action.record_member_agreement': "Đã ghi thỏa thuận bằng văn bản của thành viên: {name}",
    'settings.log.action.record_no_member_agreement': "Đã ghi nhận là không có văn bản nào với thành viên: {name}",
    'settings.log.action.withdraw_member_agreement': "Đã rút lại nội dung đã ghi về thỏa thuận bằng văn bản của thành viên: {name}",
    'settings.log.action.state_cooperative_year': "Đã xác định để tách thu nhập của năm: {name}",
    'settings.log.action.withdraw_cooperative_year': "Đã rút lại nội dung xác định để tách thu nhập của năm: {name}",
    'settings.log.action.withdraw_cooperative_member': "Đã rút thành viên hợp tác xã: {name}",
    'settings.log.action.withdraw_cooperative_charter': "Đã rút quy định của Điều lệ",
    'settings.log.action.set_vat_method': "Đã đặt phương pháp tính thuế GTGT",
    'settings.log.action.set_tax_depreciation': "Đã đặt khấu hao thuế",
    'settings.log.action.set_shareholding': "Đã đặt sở hữu cổ phần",
    'settings.log.action.set_sg_cit_choices': "Đã đặt danh sách tài khoản cho Form C-S",
    'settings.log.action.set_schedule_c_choices': "Đã đặt câu trả lời cho Schedule C",
    'settings.log.action.set_received_1099': "Đã ghi các mẫu 1099 đã nhận",
    'settings.log.action.set_party_1099': "Đã đặt việc báo cáo 1099: {name}",
    'settings.log.action.set_partnership_allocation': "Đã đặt cách chia năm khi tỷ lệ góp thay đổi",
    'settings.log.action.set_partner_shares': "Đã đặt tỷ lệ góp của thành viên",
    'settings.log.action.set_owner_approver_name': "Đã đặt tên chủ sở hữu",
    'settings.log.action.set_micro_business_kinds': "Đã đặt các loại hình kinh doanh",
    'settings.log.action.set_late_fee_rule': "Đã đặt quy tắc phí trễ hạn",
    'settings.log.action.set_landlord_year': "Đã đặt năm cho thuê",
    'settings.log.action.set_investment_valuation': "Đã đặt cách định giá khoản đầu tư",
    'settings.log.action.set_household_tax_status': "Đã đặt tình trạng thuế hộ kinh doanh",
    'settings.log.action.correct_household_tax_status': "Đã sửa tình trạng thuế hộ kinh doanh",
    'settings.log.action.set_household_tax_setup': "Đã lưu thiết lập thuế hộ kinh doanh",
    'settings.log.action.set_household_vat_cut': "Đã đặt doanh thu được giảm thuế GTGT",
    'settings.log.action.answer_household_owner_money': "Đã trả lời về tiền của chủ hộ",
    'settings.log.action.set_form_990pf_figure': "Đã đặt số liệu cho Mẫu 990-PF",
    'settings.log.action.set_form_1120h_count': "Đã đặt số lượng cho Mẫu 1120-H",
    'settings.log.action.set_fct_choices': "Đã đặt lựa chọn thuế nhà thầu nước ngoài",
    'settings.log.action.set_party_foreign_contractor': "Đã đặt điều khoản nhà thầu nước ngoài: {name}",
    'settings.log.action.set_fct_tax_for_payment': "Đã gắn thuế nhà thầu với một khoản thanh toán",
    'settings.log.action.set_fct_declare_by_month': "Đã đặt cách công ty kê khai",
    'settings.log.action.set_einvoice_settings': "Đã lưu cài đặt hóa đơn điện tử",
    'settings.log.action.einvoice_retry': "Đã gửi lại hóa đơn điện tử",
    'settings.log.action.correct_loyalty_points': "Đã điều chỉnh điểm thân thiết",
    'settings.log.action.set_covenants': "Đã đặt các cam kết",
    'settings.log.action.set_cooperative_charter': "Đã đặt quy định của Điều lệ",
    'settings.log.action.record_cooperative_member': "Đã ghi thành viên hợp tác xã: {name}",
    'settings.log.action.set_cit_return_choices': "Đã đặt lựa chọn cho tờ khai quyết toán TNDN",
    'settings.log.action.set_association_kind': "Đã đặt loại hiệp hội",
    'settings.log.action.set_annual_filing': "Đã đặt việc nộp hồ sơ hằng năm",
    'settings.log.action.set_agent_drafts_for': "Đã đặt agent soạn cho ai",
    'settings.log.action.make_budget_official': "Đã đặt ngân sách chính thức: {name}",
    'settings.log.action.credential_create': "Đã tạo đăng nhập: {name}",
    'settings.log.action.credential_revoke': "Đã thu hồi đăng nhập: {name}",
    'settings.log.action.set_vnd_statement_rates': "Đã đặt tỷ giá cho báo cáo bằng VND",
    'settings.log.action.record_vnd_rates': "Đã ghi tỷ giá VND",
    'settings.log.action.set_related_party': "Đã đặt bên liên quan: {name}",
    'settings.log.action.correct_party_gst_registration_number': "Đã sửa mã số GST: {name}",
    'settings.log.action.set_s_corp_opening_aaa': "Đã đặt AAA đầu năm",
    'settings.log.action.set_shareholder_payroll_code': "Đã đặt mã trong bảng lương: {name}",
    'settings.log.action.add_equity_group': 'Đã thêm nhóm Vốn chủ sở hữu: {name}',
    'settings.log.action.answer_purchase_payment': 'Đã trả lời về việc thanh toán hóa đơn mua',
    'settings.log.action.answer_control_finding': 'Đã trả lời phát hiện kiểm soát',
    'settings.log.action.match_fixed_asset_entry': 'Đã khớp bút toán với tài sản cố định',
    'settings.log.action.unmatch_fixed_asset_entry': 'Đã hủy khớp bút toán với tài sản cố định',
    'settings.log.action.sign_off_control_findings': 'Đã ký xác nhận các phát hiện kiểm soát',
    'settings.log.action.set_vat_cut_extensions':
      'Đã ghi việc gia hạn thuế suất GTGT 8%',
    'settings.log.action.set_tax_filing_frequency': 'Đã đặt tần suất kê khai thuế',
    'settings.log.action.set_cooperative_revenue_choice': 'Đã lưu lựa chọn thuế TNDN trên doanh thu của hợp tác xã',
    'settings.log.action.cashier_create': 'Thêm thu ngân: {name}',
    'settings.log.action.cashier_revoke': 'Thu hồi thu ngân: {name}',
    'settings.log.action.agent_refusals_dismissed':
      'Ẩn các lệnh gọi bị từ chối của agent',
    'settings.log.action.agent_token_shown': 'Hiện mã agent',
    'settings.log.action.agent_token_replaced': 'Thay mã agent: {id}',
    'settings.log.action.company_create': 'Tạo công ty: {id}',
    'settings.log.action.company_archive': 'Lưu trữ công ty: {id}',
    'settings.log.action.company_unarchive': 'Khôi phục công ty: {id}',
    'settings.log.action.company_rename': 'Đổi tên công ty: {id}',
    'settings.log.action.company_token_shown': 'Hiện mã duyệt: {id}',
    'settings.log.action.workspace_bound': 'Liên kết không gian làm việc: {id}',
    'settings.log.action.workspace_unbound':
      'Bỏ liên kết không gian làm việc: {id}',
    'settings.log.action.decide_cancel': 'Quyết định hủy: {name}',
    'home.zone.fallback':
      'Thời điểm trên các trang này đang theo UTC cho đến khi bạn chọn múi giờ của công ty (quốc gia của công ty có nhiều múi giờ, hoặc không có).',
    'home.zone.pick': 'Chọn múi giờ',
    'setup.timeZone': 'Múi giờ',
    'setup.timeZoneCountry':
      '{zone}, theo quốc gia. Bạn có thể đổi sau trong Cài đặt.',
    'setup.timeZoneAsk':
      '{country} không có một múi giờ duy nhất. Chọn múi giờ của công ty (không bắt buộc): nếu không chọn, thời điểm hiển thị theo UTC cho đến khi bạn chọn trong Cài đặt.',
    'setup.timeZoneNone': 'UTC cho đến khi bạn chọn trong Cài đặt',
    // A place's own name in this language; any other zone: its IANA name's last part.
    // ui r135 (S4 6): Vietnam has one zone: "(giờ Việt Nam)".
    'zone.city.Asia/Ho_Chi_Minh': 'Việt Nam',
    'zone.city.Asia/Saigon': 'Việt Nam',
    'zone.city.Asia/Kolkata': 'Kolkata',
    'zone.city.Asia/Calcutta': 'Kolkata',
    'zone.city.Asia/Tokyo': 'Tokyo',
    'zone.city.Asia/Shanghai': 'Thượng Hải',
    'zone.city.Asia/Singapore': 'Singapore',
    'zone.city.Europe/Zurich': 'Zurich',
    'zone.city.Europe/Warsaw': 'Warsaw',
    'zone.city.Europe/London': 'Luân Đôn',
    'zone.city.Europe/Paris': 'Paris',
    'zone.city.America/New_York': 'New York',
    'zone.city.America/Los_Angeles': 'Los Angeles',
    // #89: the US nonprofit pack (reportingPack "us-nonprofit"): t() reads
    // np.<key> first for a pack company (ui/src/lib/session.ts).
    'np.nav.profitAndLoss': 'Báo cáo hoạt động',
    'np.nav.balanceSheet': 'Tình hình tài chính',
    'np.pl.title': 'Báo cáo hoạt động',
    'np.pl.netProfit': 'Thay đổi tài sản thuần',
    'np.bs.title': 'Báo cáo tình hình tài chính',
    'np.bs.balanced':
      'Cân đối: tài sản {assets} = nợ phải trả và tài sản thuần {both}.',
    'np.bs.unbalanced':
      'Chưa cân đối: tài sản {assets}, nợ phải trả và tài sản thuần {both}.',
    'np.bs.equity': 'Tài sản thuần',
    'np.bs.totalEquity': 'Tổng tài sản thuần',
    'np.bs.totalLiabilityAndEquity': 'Tổng nợ phải trả và tài sản thuần',
    'np.bs.profitBroughtForward': 'Thay đổi tài sản thuần các kỳ trước',
    'np.bs.profitForPeriod': 'Thay đổi tài sản thuần trong kỳ',
    'np.chart.range':
      '{from} đến {to}, bằng {currency}. Từ báo cáo hoạt động và sổ ngân hàng.',
    'np.chart.netByMonth': 'Thay đổi tài sản thuần theo tháng',
    'np.chart.netHint':
      'Trên đường gốc: tài sản thuần tăng. Dưới đường gốc: giảm.',
    'np.chart.net': 'Thay đổi tài sản thuần',
    'np.statement.openPl':
      '{amount}: báo cáo hoạt động tạo nên số này, {column}',
    'np.pl.withClosingEntries':
      'Bút toán kết chuyển được tính ở đây, như báo cáo tình hình tài chính.',
    'np.nav.changesInEquity': 'Biến động tài sản thuần',
    'np.cf.method':
      'Phương pháp gián tiếp: từ thay đổi tài sản thuần, điều chỉnh các khoản không bằng tiền, các khoản chênh lệch có dòng tiền thuộc hoạt động đầu tư hoặc tài chính, và vốn lưu động.',
    // Issue 239 round 4: the bridge tab and the drivers page.
    'np.bridge.tab.bridge': "Từ tài sản thuần đến tiền",
    'np.bridge.startDiffers': "Sổ sách bắt đầu trong kỳ này, nên biến động tài sản thuần ở đây là của báo cáo lưu chuyển tiền tệ, {start}, không tính số liệu bút toán mở sổ mang vào; báo cáo hoạt động ghi {pl}.",
    'np.why.subject.netProfit': "Biến động tài sản thuần",
    'np.cf.netProfit': 'Thay đổi tài sản thuần trong kỳ',
    'np.cf.line.disposalGainLoss': 'Chênh lệch do thanh lý tài sản cố định',
    'np.cf.line.otherEquity': 'Biến động tài sản thuần khác',
    'np.cf.line.ownerContributions': 'Ghi trực tiếp vào tài sản thuần: tăng',
    'np.cf.line.distributions': 'Ghi trực tiếp vào tài sản thuần: giảm',
    'np.cf.basis.accounts':
      'Tài khoản tình hình tài chính và chỉ tiêu của chúng: {count}',
    'np.cf.source.equity': 'Một tài khoản tài sản thuần',
    'np.cf.source.equityRoot': 'Thuộc tài sản thuần',
    'np.ce.title': 'Báo cáo biến động tài sản thuần',
    'np.ce.col.capital': 'Tài sản thuần được đóng góp',
    'np.ce.col.sharePremium': 'Tài sản thuần đóng góp khác',
    'np.ce.col.otherEquity': 'Có hạn chế của nhà tài trợ',
    'np.ce.col.retainedEarnings': 'Không có hạn chế của nhà tài trợ',
    'np.ce.col.unclosedProfit': 'Thay đổi tài sản thuần chưa kết chuyển',
    'np.ce.row.profit': 'Thay đổi tài sản thuần',
    'np.ce.row.contributions': 'Ghi trực tiếp vào tài sản thuần: tăng',
    'np.ce.row.distributions': 'Ghi trực tiếp vào tài sản thuần: giảm',
    'np.ce.row.profitClosed': 'Kết chuyển vào tài sản thuần không có hạn chế',
    'np.ce.basis.title': 'Cách phân loại các tài khoản tài sản thuần',
    'np.ce.basis.accounts': 'Tài khoản tài sản thuần: {count}',
    'np.forms.statement.profitAndLoss': 'báo cáo hoạt động',
    'np.forms.statement.balanceSheet': 'báo cáo tình hình tài chính',
    'np.forms.statement.changesInEquity': 'biến động tài sản thuần',
    'np.budgets.help':
      'Thực tế là phát sinh trên sổ cái trong từng tháng, theo chiều của chính tài khoản (chi phí và tài sản: Nợ − Có; doanh thu, nợ phải trả và tài sản thuần: Có − Nợ). Chênh lệch = thực tế − ngân sách: lớn hơn 0 là vượt ngân sách, nhỏ hơn 0 là dưới ngân sách. Tài khoản tổng hợp là tổng các tài khoản con. Bút toán kết chuyển cuối năm không tính vào doanh thu và chi phí, như trong báo cáo hoạt động.',
    'np.budgets.balanceSheetNote':
      'Với tài khoản tình hình tài chính (tài sản, nợ phải trả, tài sản thuần), thực tế là phát sinh thuần trong kỳ, không phải số dư.',
    'np.budgets.root.Equity': 'Tài sản thuần',
    // #89 v2 (Product/UX S4 1, 2, 4).
    'np.chart.incomeExpense': 'Doanh thu, tài trợ và chi phí theo tháng',
    'np.chart.income': 'Doanh thu và tài trợ',
    'np.pl.totalIncome': 'Tổng doanh thu và tài trợ',
    'np.pl.totalExpense': 'Tổng chi phí',
    'np.ce.basis.chart':
      'Hệ thống tài khoản: United States - Nonprofit (net assets). Bút toán kết chuyển trong kỳ: {count}.',
    'np.cf.basis.chart':
      'Hệ thống tài khoản: United States - Nonprofit (net assets). Tài khoản tiền: {cash}.',
    // #90 (task 90ui): donor restrictions on the owner's pages.
    'statement.columns.netAssetClass': 'Theo hạn chế của nhà tài trợ',
    'statement.columns.fund': 'Theo quỹ',
    'fundStmt.plTitle': 'Báo cáo thu, chi và biến động số dư quỹ',
    'fundStmt.bsTitle': 'Bảng cân đối kế toán theo quỹ',
    'fundStmt.revenues': 'Thu',
    'fundStmt.expenses': 'Chi',
    'fundStmt.totalRevenues': 'Tổng thu',
    'fundStmt.totalExpenses': 'Tổng chi',
    'fundStmt.excess': 'Chênh lệch thu lớn hơn (nhỏ hơn) chi',
    'fundStmt.changes': 'Biến động số dư quỹ',
    'fundStmt.start': 'Số dư quỹ đầu kỳ',
    'fundStmt.transfers': 'Chuyển vào (ra)',
    'fundStmt.otherChanges': 'Biến động khác của số dư quỹ',
    'fundStmt.end': 'Số dư quỹ cuối kỳ',
    'fundStmt.assets': 'Tài sản',
    'fundStmt.liabilities': 'Nợ phải trả',
    'fundStmt.totalAssets': 'Tổng tài sản',
    'fundStmt.totalLiabilities': 'Tổng nợ phải trả',
    'fundStmt.fundBalances': 'Số dư quỹ',
    'fundStmt.total': 'Tổng cộng',
    'fundStmt.dueFrom': 'Phải thu từ {fund}',
    'fundStmt.dueTo': 'Phải trả cho {fund}',
    'fundStmt.notBalanced': 'Ở ít nhất một quỹ, tài sản trừ nợ phải trả không bằng số dư quỹ. Hãy nhờ agent của bạn kiểm tra từng tài khoản thuộc quỹ nào.',
    'fundStmt.notBalancedFund': 'Ở {fund}, tài sản trừ nợ phải trả là {net}, nhưng số dư quỹ là {balance}. Hãy nhờ agent của bạn kiểm tra từng tài khoản thuộc quỹ nào.',
    'nav.units': 'Căn và chủ căn',
    'propUnits.title': 'Căn hộ / lô',
    'propUnits.col.unit': 'Căn',
    'propUnits.col.share': 'Tỷ lệ',
    'propUnits.col.area': 'Diện tích (sq ft)',
    'propUnits.col.home.condominium': 'Dùng để ở',
    'propUnits.col.home.residential': 'Đất quy hoạch để ở',
    'propUnits.col.home.none': 'Tính vào kiểm tra nhà ở',
    'propUnits.col.unitOwner': 'Chủ căn ngày {date}',
    'propUnits.noKind': 'Hãy chọn loại hiệp hội trong Cài đặt, mục Hiệp hội: hiệp hội chung cư tính diện tích các căn dùng để ở, hiệp hội khu dân cư tính các lô đất quy hoạch để ở.',
    'propUnits.noKindViewer': 'Loại hiệp hội chưa được chọn. Chủ sở hữu chọn loại này trong Cài đặt.',
    'propUnits.toSettings': 'Mở Cài đặt',
    'propUnits.sharesTotal': 'Tổng tỷ lệ là {total}%, không phải 100%.',
    'propUnits.disabled': 'Không còn dùng',
    'propUnits.showDisabled': 'Hiện cả căn không còn dùng',
    'propUnits.none': 'Chưa có căn nào. Hãy thêm căn đầu tiên bên dưới, hoặc nhờ agent của bạn thêm.',
    'propUnits.count.other': '{count} căn',
    'propUnits.yes': 'Có',
    'propUnits.no': 'Không',
    'propUnits.ownerUntil': '{name}, đến {date}',
    'propUnits.ownerFrom': '{name}, từ {date}',
    'propUnits.reasonExample': 'Ví dụ: giấy chứng nhận của Căn 101.',
    'propUnits.add.title': 'Thêm căn',
    'propUnits.add.name': 'Căn',
    'propUnits.add.nameHelp': 'Ví dụ “Căn 101”',
    'propUnits.add.nameMissing': 'Hãy nhập căn.',
    'propUnits.add.share': 'Tỷ lệ (%)',
    'propUnits.add.shareHelp': 'Điền nếu phí được chia theo tỷ lệ. Tối đa 4 chữ số thập phân.',
    'propUnits.add.area': 'Diện tích (sq ft, không bắt buộc)',
    'propUnits.add.areaBad': 'Hãy nhập diện tích bằng số, ví dụ 850.',
    'propUnits.add.owner': 'Chủ căn (không bắt buộc)',
    'propUnits.add.ownerFrom': 'Chủ từ ngày',
    'propUnits.add.fromMissing': 'Hãy nhập ngày bắt đầu làm chủ.',
    'propUnits.add.partyMissing': 'Hãy nhập chủ căn.',
    'propUnits.add.save': 'Thêm căn',
    'propUnits.add.done': 'Đã thêm {unit}.',
    'propUnits.add.exists': '{unit} đã có. Hãy dùng tên khác.',
    'propUnits.owner.title': 'Ghi nhận đổi chủ',
    'propUnits.owner.unit': 'Căn',
    'propUnits.owner.choose': 'Chọn căn',
    'propUnits.owner.unitMissing': 'Hãy chọn căn.',
    'propUnits.owner.party': 'Chủ căn mới',
    'propUnits.owner.from': 'Từ ngày',
    'propUnits.owner.save': 'Ghi nhận',
    'propUnits.owner.done': 'Từ {date}, chủ của {unit} là {party}.',
    'propUnits.withdraw.title': 'Rút lại thay đổi gần nhất',
    'propUnits.withdraw.help': 'Dùng khi thay đổi chủ căn được ghi nhầm. Thao tác này rút lại thay đổi gần nhất của căn, tức thay đổi có ngày “Từ” muộn nhất; thay đổi vẫn nằm trong lịch sử của căn, được đánh dấu “Đã rút lại”.',
    'propUnits.withdraw.willPrevious': 'Thao tác này rút lại chủ của {unit} từ {date} ({party}). Từ {date}, chủ căn sẽ là {previous}.',
    'propUnits.withdraw.willNone': 'Thao tác này rút lại chủ của {unit} từ {date} ({party}). {unit} sẽ không còn chủ căn nào được ghi nhận.',
    'propUnits.withdraw.willBilled': '{list} vẫn tính cho {party}; các hóa đơn này giữ nguyên.',
    'propUnits.withdraw.willBilledOne': '{list} vẫn tính cho {party}; hóa đơn này giữ nguyên.',
    'propUnits.withdraw.none': '{unit} không có thay đổi chủ căn nào để rút lại.',
    'propUnits.withdraw.save': 'Rút lại',
    'propUnits.withdraw.donePrevious': 'Đã rút lại chủ của {unit} từ {date} ({party}). Từ {date}, chủ căn là {previous}, như trước.',
    'propUnits.withdraw.doneNone': 'Đã rút lại chủ của {unit} từ {date} ({party}). {unit} hiện không có chủ căn nào được ghi nhận.',
    'propUnits.withdraw.billedSingle': 'Một hóa đơn đã ghi sổ vẫn tính cho {party} đối với {unit}: {list}. Hãy nhờ agent của bạn lập hóa đơn điều chỉnh giảm.',
    'propUnits.withdraw.billedSinglePrevious': 'Một hóa đơn đã ghi sổ vẫn tính cho {party} đối với {unit}: {list}. Hãy nhờ agent của bạn lập hóa đơn điều chỉnh giảm, và lập hóa đơn cho {previous} thay thế.',
    'propUnits.withdraw.billedSeveral': '{n} hóa đơn đã ghi sổ vẫn tính cho {party} đối với {unit}: {list}. Hãy nhờ agent của bạn lập các hóa đơn điều chỉnh giảm.',
    'propUnits.withdraw.billedSeveralPrevious': '{n} hóa đơn đã ghi sổ vẫn tính cho {party} đối với {unit}: {list}. Hãy nhờ agent của bạn lập các hóa đơn điều chỉnh giảm, và lập hóa đơn cho {previous} thay thế.',
    'propUnits.withdraw.refusedNone': '{unit} không có thay đổi chủ căn nào để rút lại. Không có gì được lưu.',
    'propUnits.refused.notAssociation': 'Căn hộ / lô chỉ dành cho sổ sách của hiệp hội chủ nhà hoặc chung cư; công ty này không phải (Cài đặt, Loại hình tổ chức).',
    'propUnits.refused.share': 'Tỷ lệ từ 0% đến 100%, tối đa 4 chữ số thập phân.',
    'propUnits.refused.ownersOutOfOrder': 'Từ {date}, chủ của {unit} đã là {owner}. Hãy chọn ngày khác. Chưa lưu gì.',
    'propUnits.refused.noParty': '{party} chưa có trong sổ. Hãy nhờ agent của bạn thêm trước.',
    'propUnits.refused.noPartyAdd': '{party} chưa có trong sổ. Hãy để trống chủ căn để thêm căn ngay; khi agent của bạn đã thêm {party}, hãy ghi nhận chủ căn tại đây.',
    'propUnits.refused.noUnit': '{unit} không có trong danh sách căn.',
    'unitLedger.title': '{unit}: sổ chi tiết',
    'unitLedger.titlePlain': 'Sổ chi tiết căn',
    'unitLedger.owners': 'Chủ căn',
    'unitLedger.ownersNone': 'Chưa ghi nhận chủ căn.',
    'unitLedger.ownerWithdrawn': '{name}, từ {date}: đã rút lại',
    'unitLedger.back': 'Tất cả căn',
    'unitLedger.none': 'Chưa có hóa đơn nào cho căn này.',
    'unitLedger.lineCount.other': '{count} hóa đơn',
    'unitLedger.col.date': 'Ngày',
    'unitLedger.col.invoice': 'Hóa đơn',
    'unitLedger.col.unitOwner': 'Chủ căn',
    'unitLedger.col.billed': 'Phải thu',
    'unitLedger.col.paid': 'Đã thu',
    'unitLedger.col.outstanding': 'Còn lại',
    'unitLedger.creditNote': 'điều chỉnh giảm cho {invoice}',
    'unitLedger.paidBack': 'đã trả lại hoặc cấn trừ {amount} của chứng từ này',
    'unitLedger.notMatched': '{amount} ghi giảm chưa ghép với khoản trả lại nào của chứng từ này',
    'unitLedger.creditBalance': 'Số dư có của {unit}: {amount}',
    'unitLedger.outstanding': 'Còn phải thu của {unit}: {amount}',
    'unitLedger.allUnits': 'Tất cả căn',
    'unitLedger.tie': 'Còn phải thu của các căn {units} + hóa đơn không ghi căn {noUnit}{without} − khoản thu và khoản ghi có khác chưa áp dụng {unapplied} = {balance}, số dư của {account}.',
    'unitLedger.tieOff': 'Còn phải thu của các căn {units} + hóa đơn không ghi căn {noUnit}{without} − khoản thu và khoản ghi có khác chưa áp dụng {unapplied} cộng lại là {sum}, nhưng số dư của {account} là {balance}: chênh lệch {diff}. Hãy nhờ agent của bạn tìm khoản này.',
    'unitLedger.tie.without': ' + khoản còn nợ hoặc đã trả lại không có hóa đơn {amount}',
    'unitLedger.tie.withoutNote': 'Sổ của các căn không có khoản {amount} còn nợ hoặc đã trả lại không có hóa đơn này, và danh sách căn chậm trả cũng không tính nó. Đó có thể là một khoản phí hoặc số dư đầu kỳ ghi không có hóa đơn, một khoản thu bị ngân hàng trả lại (hóa đơn vẫn hiện là đã trả), một khoản hoàn tiền chưa ghép với hóa đơn điều chỉnh giảm, hoặc một khoản chuyển từ chủ sở hữu khác sang chủ sở hữu này. Hãy hỏi agent của bạn đó là khoản nào.',
    'settings.association.title': 'Hiệp hội',
    'settings.association.kind': 'Loại hiệp hội',
    'settings.association.kind.condominium': 'Hiệp hội quản lý chung cư',
    'settings.association.kind.residential': 'Hiệp hội quản lý khu dân cư',
    'settings.association.kindNone': 'Chưa chọn',
    'settings.association.help': 'Quyết định cách bản xem trước Form 1120-H đo kiểm tra nhà ở 85%: hiệp hội chung cư tính diện tích các căn dùng để ở; hiệp hội khu dân cư tính các lô đất quy hoạch để ở.',
    'settings.association.confirmKind': 'Ô đánh dấu “{old}” của mỗi căn khi đó sẽ có nghĩa là “{new}”. Hãy xem lại các căn sau khi đổi.',
    'settings.association.save': 'Lưu loại hiệp hội',
    'settings.association.done': 'Loại hiệp hội nay là {label}.',
    'settings.association.refusedNotAssociation':
      'Công ty này không được thiết lập là hiệp hội chủ nhà hoặc chung cư, nên không có loại hiệp hội. Loại hình của công ty nằm ở Cài đặt, Loại hình tổ chức.',
    'pl.class.withoutDonorRestrictions': 'Không có hạn chế của nhà tài trợ',
    'pl.class.withDonorRestrictions': 'Có hạn chế của nhà tài trợ',
    'pl.groupedNote.netAssetClass':
      'Hai cột: không có hạn chế của nhà tài trợ và có hạn chế (dòng có ghi một hạn chế), rồi cột tổng. Một lần giải phóng chuyển một số tiền từ cột có hạn chế sang cột không hạn chế: dòng của nó ghi + ở một cột và − ở cột kia, bằng 0 ở cột tổng.',
    'bs.netAssets.withoutDonorRestrictions':
      'Trong đó: không có hạn chế của nhà tài trợ',
    'bs.netAssets.withDonorRestrictions':
      'Trong đó: có hạn chế của nhà tài trợ',
    'nav.restrictions': 'Hạn chế của nhà tài trợ',
    'restrictions.title': 'Hạn chế của nhà tài trợ',
    'restrictions.intro':
      'Các khoản tài trợ mà nhà tài trợ giới hạn theo mục đích hoặc thời gian: đã nhận bao nhiêu, đã giải phóng bao nhiêu và còn lại bao nhiêu. Một lần giải phóng là một bản nháp: chỉ được ghi sổ khi đã duyệt.',
    'restrictions.asOf': 'Tính đến',
    'restrictions.status': 'Hiển thị',
    'restrictions.status.open': 'Chưa giải phóng hết',
    'restrictions.status.released': 'Đã giải phóng hết',
    'restrictions.status.all': 'Tất cả',
    'restrictions.kind.Purpose': 'Mục đích',
    'restrictions.kind.Time': 'Thời gian',
    'restrictions.availableFrom': 'Được giải phóng từ {date}',
    'restrictions.donor': 'Nhà tài trợ',
    'restrictions.noDonor': 'Không ghi nhà tài trợ',
    'restrictions.retired': 'Đã ngừng dùng',
    'restrictions.due': 'Đến hạn giải phóng',
    'restrictions.contributed': 'Đã nhận',
    'restrictions.released': 'Đã giải phóng',
    'restrictions.otherAmount': 'Khác (hoàn trả, số dư đầu)',
    'restrictions.left': 'Còn lại',
    'restrictions.pendingTitle': 'Nháp',
    'restrictions.pending.other': '{count} bản nháp giải phóng: {amount}',
    'restrictions.entries': 'Bút toán ({count})',
    'restrictions.entry.gift': 'Tài trợ',
    'restrictions.entry.release': 'Giải phóng',
    'restrictions.entry.opening': 'Số dư đầu',
    'restrictions.entry.adjusted': 'Khác',
    'restrictions.totals': 'Tổng các mục đang hiển thị',
    'restrictions.none': 'Không có hạn chế nào chưa giải phóng hết. Agent của bạn ghi một khoản tài trợ có hạn chế bằng cách chọn hạn chế trên dòng thu.',
    'restrictions.noneAll': 'Không có hạn chế nào của nhà tài trợ ở đây.',
    'restrictions.noneAllReleased': 'Không có hạn chế nào chưa giải phóng hết. Mọi hạn chế của nhà tài trợ ở đây đã được giải phóng hết hoặc đã ngừng dùng.',
    'restrictions.showAll': 'Xem tất cả hạn chế',
    'restrictions.release': 'Giải phóng',
    'restrictions.releaseLabel': 'Giải phóng từ “{restriction}”',
    'restrictions.release.title': 'Giải phóng từ “{restriction}”',
    'restrictions.release.amount': 'Số tiền',
    'restrictions.release.amountHint': 'Còn lại: {left}.',
    'restrictions.release.date': 'Ngày',
    'restrictions.release.remark': 'Ghi chú (không bắt buộc): đã chi cho việc gì',
    'restrictions.release.save': 'Lưu bản nháp giải phóng',
    'restrictions.release.saving': 'Đang lưu…',
    'restrictions.release.cancel': 'Hủy',
    'restrictions.form.add': 'Thêm hạn chế',
    'restrictions.form.titleNew': 'Hạn chế mới của nhà tài trợ',
    'restrictions.form.titleEdit': 'Sửa “{name}”',
    'restrictions.form.edit': 'Sửa',
    'restrictions.form.save': 'Lưu thay đổi',
    'restrictions.form.name': 'Tên',
    'restrictions.form.nameHint': 'Tên để tìm hạn chế này trên các dòng và trong danh sách. Sau khi lưu thì không đổi được.',
    'restrictions.form.purpose': 'Mục đích',
    'restrictions.form.purposeHint': 'Lời của nhà tài trợ: khoản tài trợ dùng cho việc gì, hoặc khi nào.',
    'restrictions.form.kind': 'Loại',
    'restrictions.form.kindPurpose': 'Theo mục đích: được giải phóng khi đạt mục đích.',
    'restrictions.form.kindTime': 'Theo thời gian: được giải phóng từ một ngày.',
    'restrictions.form.availableFrom': 'Được giải phóng từ ngày',
    'restrictions.form.availableFromHint': 'Ngày khoản tài trợ có thể được giải phóng. Lần giải phóng ghi ngày sớm hơn sẽ bị từ chối.',
    'restrictions.form.donor': 'Nhà tài trợ (không bắt buộc)',
    'restrictions.form.longLived': 'Dùng cho tài sản dài hạn',
    'restrictions.form.longLivedHint': 'Khoản tài trợ để mua hoặc xây dựng đất, nhà cửa hay thiết bị: tiền nhận được là dòng tiền vào từ hoạt động tài chính trên báo cáo lưu chuyển tiền tệ.',
    'restrictions.form.retired': 'Đã ngừng dùng',
    'restrictions.form.retiredHint': 'Không khoản tài trợ mới nào được chọn hạn chế này. Phần còn lại vẫn có thể giải phóng hoặc hoàn trả, và các số liệu của nó vẫn giữ nguyên.',
    'restrictions.form.saved.added': 'Đã thêm hạn chế “{name}”.',
    'restrictions.form.saved.changed': 'Đã sửa hạn chế “{name}”.',
    'restrictions.form.saved.retired': 'Đã ngừng dùng hạn chế “{name}”.',
    'restrictions.form.saved.back': 'Hạn chế “{name}” có thể dùng lại.',
    'restrictions.form.refusal.taken': 'Đã có hạn chế tên “{name}”.',
    'restrictions.form.refusal.needDay': 'Hạn chế theo thời gian cần có ngày được giải phóng.',
    'restrictions.form.refusal.noDonor': 'Không có nhà tài trợ “{name}”.',
    'restrictions.form.needName': 'Hãy nhập tên.',
    'restrictions.form.needPurpose': 'Hãy nhập mục đích.',
    'restrictions.form.reason': 'Hạn chế của nhà tài trợ, đặt trên trang Hạn chế của nhà tài trợ',
    'restrictions.releaseCard.facts': 'Giải phóng {amount} từ “{restriction}” vào ngày {date}: hiện còn {leftNow}, sau lần giải phóng này còn {leftAfter}. Khoản {amount} chuyển từ tài sản thuần có hạn chế của nhà tài trợ sang tài sản thuần không có hạn chế của nhà tài trợ. Tổng tài sản thuần không đổi.',
    'restrictions.releaseCard.more': 'Cộng lại, các khoản này nhiều hơn số còn lại sau lần giải phóng này, nên khoản nào được ghi sổ sau cùng sẽ bị từ chối.',
    'restrictions.releaseCard.another': 'Còn 1 lần giải phóng khác ({amount}) từ hạn chế này đang chờ duyệt.',
    'restrictions.releaseCard.others.other': 'Còn {count} lần giải phóng khác ({amount}) từ hạn chế này đang chờ duyệt.',
    'restrictions.release.waitsNote':
      'Thao tác này tạo một bản nháp. Bản nháp chờ duyệt và chỉ được ghi sổ khi đã duyệt.',
    'restrictions.release.saved':
      'Đã lưu bản nháp giải phóng {name} ({amount}). Bản nháp đang chờ duyệt: chưa có gì được ghi sổ cho đến khi được duyệt.',
    'restrictions.release.openDraft': 'Mở bản nháp',
    'restrictions.release.needAmount': 'Nhập số tiền cần giải phóng.',
    'restrictions.release.needDate': 'Nhập ngày.',
    'restrictions.release.badAmount': 'Nhập số tiền lớn hơn 0.',
    'restrictions.refusal.RESTRICTION_EXCEEDED':
      'Khoản giải phóng {amount} từ "{restriction}" lớn hơn phần còn lại vào ngày {date} ({left}).',
    'restrictions.refusal.lineExceeded':
      'Lấy {amount} từ "{restriction}" là nhiều hơn phần còn lại vào ngày {date} ({left}).',
    'restrictions.refusal.RESTRICTION_NOT_YET_AVAILABLE':
      'Chỉ có thể giải phóng "{restriction}" từ ngày {availableFrom}.',
    'restrictions.refusal.RESTRICTION_NOT_ALLOWED':
      'Chỉ dòng thu hoặc tài sản thuần có hạn chế của nhà tài trợ mới được ghi một hạn chế.',
    'restrictions.refusal.RESTRICTION_REQUIRED':
      'Tài sản thuần có hạn chế của nhà tài trợ cần ghi rõ hạn chế mà nó thuộc về.',
    'restrictions.refusal.RESTRICTION_DISABLED': '“{restriction}” đã ngừng dùng: không khoản tài trợ mới nào được chọn hạn chế này. Nếu khoản tài trợ này có cùng mục đích, hãy dùng lại hạn chế đó trước ở trang Hạn chế của nhà tài trợ; nếu không, hãy chọn hạn chế mà nhà tài trợ đã đặt cho khoản này.',
    'restrictions.refusal.RESTRICTION_NOT_FOUND':
      '"{restriction}" không tồn tại.',
    'restrictions.refusal.PACK_REQUIRED':
      'Hạn chế của nhà tài trợ chỉ dùng cho công ty theo hệ thống tài khoản US nonprofit.',
    'draft.col.donorRestriction': 'Hạn chế của nhà tài trợ',
    'draft.restrictionNone': 'Không có hạn chế của nhà tài trợ',
    'restrictions.invoice.notIncome': 'Mặt hàng của dòng này không ghi vào tài khoản doanh thu, nên dòng này không thể ghi hạn chế của nhà tài trợ. Hãy ghi khoản tài trợ bằng một mặt hàng ghi vào doanh thu; nếu dòng này không phải khoản tài trợ có hạn chế, hãy chọn Không có hạn chế của nhà tài trợ.',
    'restrictions.invoice.notIncomeAt': 'Mặt hàng của dòng này ghi vào tài khoản “{account}”, không phải tài khoản doanh thu, nên dòng này không thể ghi hạn chế của nhà tài trợ. Hãy ghi khoản tài trợ bằng một mặt hàng ghi vào doanh thu; nếu dòng này không phải khoản tài trợ có hạn chế, hãy chọn Không có hạn chế của nhà tài trợ.',
    'restrictions.invoice.discounted': 'Một chính sách giá đang giảm giá cho mặt hàng của dòng này, nên dòng này không thể ghi hạn chế của nhà tài trợ: hạn chế sẽ ghi nhiều hơn số tiền thực nhận. Hãy ghi khoản tài trợ bằng một mặt hàng không được giảm giá, đúng số tiền thực nhận.',
    'taxChosen.title':
      'Mẫu thuế do Pacioli chọn',
    'taxChosen.line':
      'Dòng {line}',
    'taxChosen.mark':
      'Dòng {line}: Pacioli chọn',
    'taxChosen.counterpart.bill':
      'Mẫu thuế của mặt hàng dùng cho bán ra, nên Pacioli dùng mẫu mua vào cùng thuế suất và cùng loại. Hãy đối chiếu với hóa đơn của nhà cung cấp.',
    'taxChosen.counterpart.sale':
      'Mẫu thuế của mặt hàng dùng cho mua vào, nên Pacioli dùng mẫu bán ra cùng thuế suất và cùng loại. Hãy kiểm tra mẫu này có đúng với lần bán này không.',
    'taxChosen.order.bill':
      'Mẫu thuế của mặt hàng dùng cho bán ra, nên Pacioli dùng mẫu thuế trên đơn hàng {order}.',
    'taxChosen.order.sale':
      'Mẫu thuế của mặt hàng dùng cho mua vào, nên Pacioli dùng mẫu thuế trên đơn hàng {order}.',
    'taxChosen.orderCounterpart.bill':
      'Mẫu thuế trên đơn hàng {order} dùng cho bán ra, nên Pacioli dùng mẫu mua vào cùng thuế suất và cùng loại. Hãy đối chiếu với hóa đơn của nhà cung cấp.',
    'taxChosen.orderCounterpart.sale':
      'Mẫu thuế trên đơn hàng {order} dùng cho mua vào, nên Pacioli dùng mẫu bán ra cùng thuế suất và cùng loại. Hãy kiểm tra mẫu này có đúng với lần bán này không.',
    'taxChosen.orderDiffers.bill':
      'Đơn hàng {order} ghi {orderTax}, còn thuế của mặt hàng là {itemTax}. Pacioli dùng thuế trên đơn hàng. Hãy đối chiếu với hóa đơn của nhà cung cấp.',
    'taxChosen.orderDiffers.sale':
      'Đơn hàng {order} ghi {orderTax}, còn thuế của mặt hàng là {itemTax}. Pacioli dùng thuế trên đơn hàng. Hãy kiểm tra xem mức này có đúng với mặt hàng không.',
    'taxChosen.orderOnly.bill':
      'Mặt hàng không có thuế, nên Pacioli dùng thuế trên đơn hàng {order}, {orderTax}. Hãy đối chiếu với hóa đơn của nhà cung cấp.',
    'taxChosen.orderOnly.sale':
      'Mặt hàng không có thuế, nên Pacioli dùng thuế trên đơn hàng {order}, {orderTax}. Hãy kiểm tra xem mức này có đúng với mặt hàng không.',
    'taxChosen.itemCutEnded.bill':
      'Đơn hàng {order} ghi {orderTax}, nhưng hàng được nhận ngày {received}, sau khi mức 8% hết hiệu lực vào cuối ngày {through}. Pacioli dùng {tax}, thuế của mặt hàng. Nếu hóa đơn của nhà cung cấp ghi 8%, hãy yêu cầu agent dùng mức đó.',
    'taxChosen.itemCutEnded.sale':
      'Đơn hàng {order} ghi {orderTax}, nhưng mức 8% đã hết hiệu lực vào cuối ngày {through}, còn ngày tính thuế là {day}. Pacioli dùng {tax}, thuế của mặt hàng. Hãy kiểm tra xem mức này có đúng với mặt hàng không.',
    'taxChosen.itemCutEnded.part':
      'Trong số {units}, có {early} đã được nhận chậm nhất ngày {through}: nếu phần đó chịu mức 8%, hãy yêu cầu agent lập hóa đơn riêng.',
    'taxChosen.itemCutOutside.bill':
      'Đơn hàng {order} ghi {orderTax}, nhưng Pacioli không có thông tin về mức 8% vào ngày {day}. Pacioli dùng {tax}, thuế của mặt hàng. Hãy đối chiếu với hóa đơn của nhà cung cấp.',
    'taxChosen.itemCutOutside.sale':
      'Đơn hàng {order} ghi {orderTax}, nhưng Pacioli không có thông tin về mức 8% vào ngày {day}. Pacioli dùng {tax}, thuế của mặt hàng. Hãy kiểm tra xem mức này có đúng với mặt hàng không.',
    'taxChosen.itemOrderNoGst.bill':
      'Đơn hàng {order} ghi {orderTax}, mã này cần số đăng ký GST, mà công ty chưa có số đó trong Cài đặt. Pacioli dùng {tax}, thuế của mặt hàng. Hãy đối chiếu với hóa đơn của nhà cung cấp.',
    'taxChosen.itemOrderNoGst.sale':
      'Đơn hàng {order} ghi {orderTax}, mã này cần số đăng ký GST, mà công ty chưa có số đó trong Cài đặt. Pacioli dùng {tax}, thuế của mặt hàng. Hãy kiểm tra xem mức này có đúng với mặt hàng không.',
    'taxChosen.itemOrderOther.bill':
      'Mẫu thuế trên đơn hàng {order}, {orderTax}, dùng cho bán ra, và không có mẫu mua vào nào tương ứng rõ ràng. Pacioli dùng {tax}, thuế của mặt hàng. Hãy đối chiếu với hóa đơn của nhà cung cấp.',
    'taxChosen.itemOrderOther.sale':
      'Mẫu thuế trên đơn hàng {order}, {orderTax}, dùng cho mua vào, và không có mẫu bán ra nào tương ứng rõ ràng. Pacioli dùng {tax}, thuế của mặt hàng. Hãy kiểm tra xem mức này có đúng với mặt hàng không.',
    'taxChosen.itemOrderNone.bill':
      'Đơn hàng {order} không ghi thuế ở dòng này. Pacioli dùng {tax}, thuế của mặt hàng. Hãy đối chiếu với hóa đơn của nhà cung cấp.',
    'taxChosen.itemOrderNone.sale':
      'Đơn hàng {order} không ghi thuế ở dòng này. Pacioli dùng {tax}, thuế của mặt hàng. Hãy kiểm tra xem mức này có đúng với mặt hàng không.',
    'draft.lineRefusal.itemDefaultTaxPurchase':
      'Mặt hàng {item} có mẫu thuế mặc định là {tax}, dùng cho bán ra. Với lần mua này, hãy chọn {takes} hoặc một mẫu thuế khác.',
    'draft.lineRefusal.itemDefaultTaxSale':
      'Mặt hàng {item} có mẫu thuế mặc định là {tax}, dùng cho mua vào. Với lần bán này, hãy chọn {takes} hoặc một mẫu thuế khác.',
    'draft.lineRefusal.itemDefaultTaxPurchaseNone':
      'Mặt hàng {item} có mẫu thuế mặc định là {tax}, dùng cho bán ra. Với lần mua này, hãy chọn một mẫu thuế mua vào.',
    'draft.lineRefusal.itemDefaultTaxSaleNone':
      'Mặt hàng {item} có mẫu thuế mặc định là {tax}, dùng cho mua vào. Với lần bán này, hãy chọn một mẫu thuế bán ra.',
    'draft.lineRefusal.itemTaxOnRevenue':
      'Mặt hàng {item} có mẫu thuế riêng {tax}, nhưng bạn nộp thuế GTGT theo tỷ lệ % trên doanh thu nên hóa đơn bán ra không có dòng thuế GTGT. Đừng chọn mẫu thuế khác. Hãy nhờ agent bỏ thuế của mặt hàng này và đặt giá bằng số tiền khách trả. Giá tại quầy cũng thay đổi theo.',
    'draft.lineRefusal.itemTaxOnRevenueGroup':
      'Mặt hàng {item} bán với mẫu thuế {tax}, và nhóm hàng {group} có thuế mà trợ lý không đổi được, nhưng bạn nộp thuế GTGT theo tỷ lệ % trên doanh thu nên hóa đơn bán ra không có dòng thuế GTGT. Đừng chọn mẫu thuế khác. Hãy nhờ agent tạo lại mặt hàng này không thuộc nhóm nào, theo giá khách trả.',
    'draft.lineRefusal.itemDefaultTax':
      'Mặt hàng {item} có mẫu thuế mặc định {tax}, và sổ sách áp dụng mẫu này cho mọi dòng của mặt hàng. Hãy chọn {tax}, hoặc một mẫu thuế khác, cho dòng này.',
    'draft.lineRefusal.discountsOff': 'Chính sách giá {rule} giảm giá cho mặt hàng này, nhưng giảm giá đang tắt trong cài đặt kế toán của công ty, nên không lưu được dòng này. Hãy nhờ agent bật giảm giá, kèm một tài khoản chiết khấu, hoặc ngừng dùng chính sách giá này.',
    'draft.lineRefusal.couponOnly': 'Chính sách giá {rule} chỉ giảm giá cho mặt hàng này khi có mã giảm giá, và hóa đơn này không có mã nào của chính sách đó. Pacioli vẫn sẽ giảm giá, nên không lưu được dòng này. Hãy nhờ agent lưu hóa đơn kèm mã giảm giá của chính sách đó, hoặc ngừng dùng chính sách giá này.',
    'draft.lineRefusal.freeItems': 'Chính sách giá {rule} tặng kèm mặt hàng miễn phí, nhưng Pacioli không nhận mặt hàng miễn phí trên hóa đơn, nên không lưu được dòng này. Hãy nhờ agent ngừng dùng chính sách giá này.',
    'draft.lineRefusal.freeItemAdded': 'Một chính sách giá đã thêm mặt hàng miễn phí “{item}” vào hóa đơn này. Pacioli không nhận mặt hàng miễn phí trên hóa đơn, nên không lưu được hóa đơn. Hãy nhờ agent ngừng dùng chính sách giá đã thêm mặt hàng đó.',
    'draft.lineRefusal.otherUnit': 'Chính sách giá {rule} tính giá mặt hàng này theo đơn vị {stockUnit}, còn dòng này dùng đơn vị {unit}, nên không lưu được dòng này. Hãy nhờ agent nhập dòng này theo đơn vị {stockUnit}.',
    // task 108b (issue 108): the Accounting books page.
    'nav.accountingBooks': 'Sổ kế toán',
    'books.title': 'Sổ kế toán',
    'books.intro':
      'Các sổ kế toán Thông tư 133 yêu cầu doanh nghiệp nhỏ và vừa mở, đọc từ sổ cái theo đúng các cột của thông tư. Bản xem trước: Pacioli không bao giờ nộp.',
    'books.intro.tt99': 'Các sổ kế toán Thông tư 99/2025 hướng dẫn doanh nghiệp mở, đọc từ sổ cái theo đúng các cột của mẫu sổ (thông tư đưa ra các mẫu để tham khảo: doanh nghiệp có thể tự thiết kế). Bản xem trước: Pacioli không bao giờ nộp.',
    'books.formsLink': 'Mẫu báo cáo theo quy định',
    'books.earlierTypeLine': 'Đến ngày {to}, loại hình của công ty này là {type}: sổ kế toán của những ngày đó được đọc với kỳ kết thúc chậm nhất vào ngày {to}.',
    'forms.booksLink': 'Sổ kế toán (Thông tư 133)',
    'forms.booksLink.tt99': 'Sổ kế toán (Thông tư 99)',
    'books.all': 'Tất cả các sổ',
    'books.unknown': 'Không có sổ {book} để mở.',
    'books.intro.household': 'Các sổ Thông tư 152/2025 yêu cầu hộ kinh doanh ghi, lấy từ số liệu đã ghi theo đúng cột của thông tư: S1a-HKD, S2a-HKD, hoặc S2b-HKD đến S2e-HKD, theo tình trạng thuế, và S3a-HKD cho thuế khác. Hộ kinh doanh không phải doanh nghiệp, nên sổ theo Thông tư 133 không có trong danh sách. Bản xem trước: Pacioli không nộp hồ sơ.',
    'books.notOwn.household': '{book} là sổ theo Thông tư 133/2016, dành cho doanh nghiệp. Hộ kinh doanh không phải doanh nghiệp: sổ của hộ ở bên dưới.',
    'books.intro.micro': 'Các sổ Thông tư 58/2026 yêu cầu doanh nghiệp siêu nhỏ ghi, theo nhóm thuế, lấy từ số liệu đã ghi theo đúng cột của thông tư. Sổ theo Thông tư 133 không có trong danh sách: đó không phải sổ của doanh nghiệp siêu nhỏ. Bản xem trước: Pacioli không nộp hồ sơ.',
    'books.micro.tt132': 'Năm tài chính này bắt đầu ngày {date}, trước ngày 01/7/2026, nên áp dụng Thông tư 132/2018, không phải Thông tư 58/2026 (Điều 12). Pacioli không có sổ theo Thông tư 132: sổ theo Thông tư 58 chỉ hiển thị số liệu.',
    'books.micro.tt132NotPrinted': 'Kỳ này thuộc năm tài chính vẫn áp dụng Thông tư 132/2018 (bắt đầu trước ngày 01/7/2026), nên Pacioli chỉ hiển thị sổ theo Thông tư 58 trên màn hình, không in: sổ in theo Thông tư 58 sẽ như được lập theo sai thông tư. Hãy in một kỳ thuộc năm tài chính bắt đầu từ ngày 01/7/2026 trở đi.',
    'books.micro.noGroup': 'Chưa chọn nhóm thuế nên chưa có sổ nào theo Thông tư 58 được mở: nhóm (phương pháp tính thuế GTGT và TNDN) quyết định sổ nào (Điều 4 khoản 1). Chủ doanh nghiệp chọn nhóm trong Cài đặt, ở thẻ Loại hình tổ chức.',
    'books.micro.group': 'Hôm nay, {date}: nhóm {group} ({words}); doanh nghiệp mở {books}.',
    'books.micro.groupOn': 'Ngày {date}: nhóm {group} ({words}); doanh nghiệp mở {books}.',
    'books.micro.tt132Wait':
      'Năm tài chính này bắt đầu ngày {date}, trước ngày 01/7/2026, nên áp dụng Thông tư 132/2018 (Điều 12). Pacioli không có sổ theo Thông tư 132, và nhóm thuế theo Thông tư 58 bắt đầu từ ngày {first}, nên năm này không hiển thị sổ nào.',
    'books.micro.notYet':
      'Nhóm thuế theo Thông tư 58 áp dụng cho doanh nghiệp này từ ngày {first}, nên trước ngày đó không hiển thị sổ nào.',
    'books.micro.next':
      'Từ ngày {date}: nhóm {group} ({words}); doanh nghiệp mở {books}.',
    'books.micro.noGroupFrom':
      'Chưa chọn nhóm thuế từ ngày {date}: nhóm (phương pháp tính thuế GTGT và TNDN) quyết định doanh nghiệp mở sổ nào theo Thông tư 58 (Điều 4 khoản 1). Chủ doanh nghiệp chọn nhóm trong Cài đặt, ở thẻ Loại hình tổ chức.',
    'books.micro.from':
      'Từ ngày {date}',
    'books.micro.optional':
      'Mọi nhóm thuế cũng có thể mở {books} (Thông tư 58/2026 Điều 9 khoản 1).',
    'books.micro.noGroupYet':
      'Chưa có nhóm thuế',
    'books.micro.notKeptBy':
      'Nhóm thuế {group} không mở sổ này',
    'books.micro.notKeptPeriod':
      'Không có gì để hiển thị: {book} được mở theo nhóm thuế {groups} (Thông tư 58/2026), và từ ngày {from} đến ngày {to} công ty không thuộc nhóm nào mở sổ này.',
    'books.notOwn.micro': '{book} là sổ theo Thông tư 133/2016. Doanh nghiệp siêu nhỏ ghi sổ theo Thông tư 58/2026 (năm tài chính bắt đầu trước ngày 01/7/2026: Thông tư 132/2018).',
    'books.noneYet': 'Pacioli chưa có sổ nào của công ty này.',
    'books.notApplies': 'Không áp dụng cho công ty này',
    'books.others': 'Sổ của các thông tư khác ({n}): không áp dụng cho công ty này',
    'books.others.household': 'Các sổ không tình trạng thuế nào của bạn trong năm tài chính này phải mở ({n})',
    'books.statusDays': 'Mở theo những ngày tình trạng thuế của bạn phải ghi sổ này trong năm tài chính, từ {from} đến {to}: ngày của tình trạng khác sẽ trộn số liệu vào. Chọn kỳ khác ở trên.',
    'books.statusDaysMixed': 'Tình trạng thuế của bạn phải ghi sổ này từ {from} đến {to}. Kỳ này còn gồm ngày của tình trạng thuế khác, nên số liệu bị trộn lẫn.',
    'books.statusDaysOutside': 'Tình trạng thuế của bạn phải ghi sổ này từ {from} đến {to}. Kỳ này nằm ngoài những ngày đó: số liệu hiển thị là của những ngày thuộc tình trạng thuế khác.',
    'books.statusDaysLink': 'Mở theo những ngày đó',
    'books.choose': 'Sổ',
    'books.account': 'Tài khoản',
    'books.accountHint': 'ví dụ {code}',
    'books.party': 'Đối tượng',
    'books.narrow': 'Xem',
    'books.pdf': 'Lưu thành PDF',
    'books.preview':
      'Bản xem trước: kế toán trong nước chưa rà soát mẫu sổ này.',
    'books.source': 'Mẫu sổ đọc từ:',
    'books.empty': 'Sổ không có số liệu trong kỳ này.',
    'books.row.closing': 'Số dư cuối kỳ',
    'books.row.quarterToDate': 'Cộng lũy kế từ đầu quý',
    'books.row.monthClosing': 'Số dư cuối tháng',
    'books.row.monthTotal': 'Cộng số phát sinh tháng',
    'books.row.total': 'Cộng',
    'books.row.movements': 'Số phát sinh trong kỳ',
    'books.row.opening': 'Số dư đầu kỳ',
    'books.row.priceDifference': 'Chênh lệch giá bình quân gia quyền so với sổ',
    'books.row.payablePit': 'Thuế TNCN phải nộp',
    'books.row.pitReduction': 'Số thuế TNCN được giảm 30% (Nghị định 398/2026)',
    'books.row.payableVat': 'Thuế GTGT phải nộp',
    'books.row.payableVatCutBack': 'Chưa trừ phần giảm thuế GTGT đến 31/12/2026: nếu đã khai có trừ phần này thì số được giảm lại ít hơn',
    'books.row.payableVatCut': 'Chưa trừ phần giảm thuế GTGT đến 31/12/2026: có thể tới 1/5 không phải nộp, nếu hóa đơn ghi số được giảm',
    'books.row.groupVatCutOff': 'Đã trừ phần giảm thuế GTGT',
    'books.row.payableVatFull': 'Trước khi giảm: thuế GTGT theo tỷ lệ đầy đủ',
    'books.row.payableVatCutOff': 'Đã trừ phần giảm thuế GTGT theo doanh thu chủ hộ nhập là đã lập hóa đơn có giảm (Nghị định 174/2025)',
    'books.row.payableVatCutRest': 'Một phần doanh thu tính theo tỷ lệ đầy đủ: chưa nhập số, số đã nhập không còn khớp với sổ, hoặc các ngày của sổ này chỉ là một phần của kỳ đã nhập',
    'books.row.groupPit': 'Thuế TNCN',
    'books.row.taxWorkedOut': 'Số thuế tính theo doanh thu ở trên',
    'books.row.groupCit': 'Thuế TNDN',
    'books.row.taxWorkedOutPart': 'Số thuế tính theo doanh thu ở trên, chưa đủ: còn doanh thu chưa tính được thuế này',
    'books.row.taxNotCounted': 'Doanh thu tài chính, chưa tính vào số thuế TNDN ở trên; lãi tiền gửi, lãi cho vay cũng chịu thuế',
    'books.row.taxWorkedOut.vat': 'Thuế GTGT tính theo doanh thu ở trên',
    'books.row.taxWorkedOutPart.vat': 'Thuế GTGT tính theo doanh thu ở trên, chưa đủ: còn doanh thu chưa tính được thuế này',
    'books.row.payable.vat': 'Thuế GTGT đã ghi sổ trong kỳ',
    'books.row.taxWorkedOut.cit': 'Thuế TNDN tính theo doanh thu ở trên',
    'books.row.taxWorkedOutPart.cit': 'Thuế TNDN tính theo doanh thu ở trên, chưa đủ: còn doanh thu chưa tính được thuế này',
    'books.row.payable.cit': 'Thuế TNDN đã ghi sổ trong kỳ',
    'books.row.taxNotBooked': 'Số đã ghi sổ khác với số thuế tính ở trên. Pacioli không tự ghi số thuế này: hãy nhờ kế toán hoặc trợ lý ghi',
    'books.row.groupVat': 'Thuế GTGT',
    'books.row.groupTotal': 'Tổng cộng',
    'books.row.closingPayable': 'Số thuế còn phải nộp cuối kỳ',
    'books.row.closingCarried': 'Thuế GTGT còn được khấu trừ chuyển kỳ sau',
    'books.row.refunded': 'Số thuế GTGT được hoàn',
    'books.row.paid': 'Số thuế đã nộp',
    'books.row.payable': 'Số thuế phải nộp',
    'books.row.openingPayable': 'Số thuế còn phải nộp đầu kỳ',
    'books.row.openingCarried': 'Thuế GTGT còn được khấu trừ đầu kỳ',
    'books.row.totalOut': 'Tổng tiền chi ra trong kỳ',
    'books.row.totalIn': 'Tổng tiền thu vào trong kỳ',
    'books.layout.VN-S12-DNN': 'Cho 131 và 331: mỗi tài khoản và đối tượng một phần (các dòng không có đối tượng ở phần riêng), mỗi phần có số dư đầu kỳ, các dòng tách theo tài khoản đối ứng (E) và số dư sau mỗi dòng (4 Nợ, 5 Có). Cột 1 (thời hạn được chiết khấu) để trống: Pacioli không theo dõi. Chỉ bằng đồng.',
    'books.layout.VN-S09-DNN': 'Từ sổ tài sản cố định, mỗi loại tài sản một phần: các tài sản được sử dụng vào một lúc nào đó trong kỳ. B và C là bút toán mua tài sản (để trống khi tài sản vào từ số dư đầu, hoặc không tìm được); E (nước sản xuất) để trống; 2 và 3 là tỷ lệ và mức khấu hao một năm theo đường thẳng; 4 là khấu hao đã trích đến khi ghi giảm; I, K và L là bút toán, ngày và lý do ghi giảm.',
    'books.layout.VN-S13-DNN':
      'Cho 131 và 331: mỗi tài khoản, đối tượng và loại ngoại tệ một phần, mỗi dòng bằng nguyên tệ và quy ra đồng. Cột 1 là tỷ giá ghi sổ của từng dòng (số đồng = tỷ giá × số nguyên tệ): với khoản thanh toán là tỷ giá ghi sổ của khoản nợ, có thể khác tỷ giá ngân hàng hôm đó. Số nguyên tệ của một dòng lấy từ chính dòng sổ cái, từ tổng hóa đơn hoặc hóa đơn điều chỉnh giảm, hoặc với khoản ứng trước chưa có hóa đơn, từ dòng tiền mặt hay tiền gửi duy nhất bằng ngoại tệ đó trên cùng chứng từ (dòng ghi rõ). Đánh giá lại chỉ có số đồng. Các dòng khác ghi “không ghi nhận nguyên tệ” và phần kiểm tra nêu tên. Muốn sổ cái tự giữ số nguyên tệ, hãy mở tài khoản theo ngoại tệ (tài khoản con USD của 131 hoặc 331) trước bút toán đầu tiên. Cột 2 (thời hạn được chiết khấu) để trống: Pacioli không theo dõi.',
    'books.layout.VN-S14-DNN':
      'Cho 136, 138, 141, 334, 336 và 338: mỗi tài khoản, đối tượng và loại ngoại tệ một phần, mỗi dòng bằng nguyên tệ và quy ra đồng. Cột 1 là tỷ giá ghi sổ của từng dòng (số đồng = tỷ giá × số nguyên tệ). Số nguyên tệ của một dòng lấy từ chính dòng sổ cái, hoặc với bút toán không gắn hóa đơn, từ dòng tiền mặt hay tiền gửi duy nhất bằng ngoại tệ đó trên cùng chứng từ (dòng ghi rõ). Đánh giá lại chỉ có số đồng. Các dòng khác ghi “không ghi nhận nguyên tệ” và phần kiểm tra nêu tên. Muốn sổ cái tự giữ số nguyên tệ, hãy mở tài khoản theo ngoại tệ trước bút toán đầu tiên.',
    'books.layout.VN-S05-DNN': 'Tiền gửi bằng đồng (1121), mỗi tài khoản ngân hàng một phần, tiêu đề là tên tài khoản (nên ghi tên ngân hàng và số tài khoản). Cột 3 là số còn lại ở ngân hàng sau mỗi dòng. Tiền gửi ngoại tệ (1122) không có trong sổ này.',
    'books.layout.VN-S04b-DNN': 'Sổ quỹ kèm tài khoản đối ứng (F), dành cho kế toán: tiền mặt bằng đồng (1111), mỗi quỹ một phần, số tồn (3) sau mỗi dòng.',
    'books.layout.VN-S04a-DNN': 'Tiền mặt bằng đồng (1111), mỗi quỹ một phần. Cột 3 là tồn quỹ cuối mỗi ngày, ở dòng cuối của ngày. Tiền mặt ngoại tệ (1112) không có trong sổ này.',
    'books.layout.VN-S03b-DNN': 'Mỗi tài khoản cấp 1 có số dư hoặc phát sinh là một phần, gồm các dòng của tài khoản cấp dưới, theo tháng: cộng phát sinh tháng, số dư cuối tháng và lũy kế từ đầu quý. Số dư ghi bên Nợ hoặc Có theo bên của nó. Cột E (trang nhật ký chung) để trống; G là dòng trong S03a-DNN. Năm chưa kết chuyển qua 911 mang doanh thu và chi phí sang số dư đầu năm sau.',
    'books.layout.VN-S03a-DNN': 'Mọi bút toán trong kỳ, từng dòng, dòng Nợ trước, mỗi tài khoản một dòng; cột H là tài khoản của chính dòng đó. Pacioli không dùng sổ nhật ký đặc biệt nên mọi bút toán đều ở đây, và không chia trang: “Cộng” là tổng của kỳ.',
    'books.sourceSecondary': 'Mẫu sổ được đọc từ một bản sao các mẫu của thông tư trên cơ sở dữ liệu pháp luật, không phải từ Công báo:',
    'books.layoutTitle': 'Cách đọc sổ này',
    'books.problem.party': 'Không có đối tượng tên “{party}”: hãy chọn một đối tượng trong danh sách.',
    'books.problem.accountOnly': '{book} chỉ ghi {accounts}.',
    'books.problem.accountMatches': 'Mã {account} là mã của nhiều tài khoản: hãy nhập tên tài khoản.',
    'books.problem.account': 'Không có tài khoản {account} trong hệ thống tài khoản này.',
    'books.check.title': 'Kiểm tra của sổ',
    'books.check.ties': 'khớp',
    'books.check.differs': 'không khớp',
    'books.check.alertTitle': 'Sổ này không khớp với sổ cái',
    'books.check.noticeTitle': 'Có dòng cần xem lại',
    'books.check.noticeWhy':
      'Sổ khớp với sổ cái. Có dòng không ghi nhận nguyên tệ, hoặc số nguyên tệ và số đồng không cùng về 0: các dòng này được liệt kê dưới sổ. Hãy xem lại trước khi dựa vào số nguyên tệ.',
    'books.check.toLookAt': 'cần xem lại',
    'books.check.why':
      'Số liệu của sổ khác với Bảng cân đối tài khoản cùng kỳ. Các chênh lệch được liệt kê dưới sổ: hãy xem các nghiệp vụ đó trước khi sử dụng sổ.',
    'books.check.journal-balances-and-equals-trial-balance':
      'Tổng phát sinh Nợ = Có = Bảng cân đối tài khoản',
    'books.check.sections-equal-trial-balance':
      'Số dư và số phát sinh = Bảng cân đối tài khoản',
    'books.check.register-equals-ledger':
      'Nguyên giá và hao mòn = số dư tài khoản',
    'books.check.foreign-sections-equal-party-book':
      'Số đồng của mỗi đối tượng (mọi loại ngoại tệ và phần chỉ có đồng) = phần của đối tượng trên sổ chi tiết thanh toán',
    'books.check.foreign-amounts-recorded':
      'Mọi dòng có số nguyên tệ',
    'books.check.foreign-balance-equals-open-invoices':
      'Số dư nguyên tệ = số hóa đơn còn phải thu, phải trả + các dòng không gắn hóa đơn',
    'books.check.foreign-zero-dong-left':
      'Số nguyên tệ và số đồng cùng về 0',
    'books.check.toLookAtCount': '({count} mục cần xem)',
    'books.foreign.missing.noForeignLine':
      'chứng từ không có dòng tiền bằng ngoại tệ',
    'books.foreign.missing.twoForeignLines':
      'chứng từ có hơn một dòng bằng ngoại tệ',
    'books.foreign.missing.otherLines':
      'chứng từ có dòng khác trên tài khoản hoặc đối tượng khác',
    'books.foreign.missing.extraLines':
      'chứng từ có dòng khác (phí, chênh lệch tỷ giá ghi tay)',
    'books.foreign.missing.amountsDiffer':
      'số đồng của dòng tiền khác (phí hoặc tách dòng)',
    'books.foreign.missing.invoiceRows':
      'các dòng của hóa đơn trên tài khoản không bằng tổng hóa đơn',
    'books.foreign.missing.adjustment':
      'điều chỉnh chỉ có số đồng trên tài khoản ngoại tệ',
    'books.foreign.missing.notKept': 'chứng từ không giữ số nguyên tệ',
    'books.foreign.inOpening': 'nằm trong số dư đầu kỳ, không có dòng riêng',
    'books.foreign.zeroForeign.debit': '{zero}, còn {amount} bên Nợ',
    'books.foreign.zeroForeign.credit': '{zero}, còn {amount} bên Có',
    'books.foreign.zeroDong.debit': 'còn {amount} bên Nợ, {zero}',
    'books.foreign.zeroDong.credit': 'còn {amount} bên Có, {zero}',
    'books.about.VN-S03a-DNN':
      'Mọi nghiệp vụ theo thứ tự thời gian, mỗi dòng với tài khoản và số Nợ, Có: sổ để ghi vào Sổ Cái.',
    'books.about.VN-S03b-DNN':
      'Số dư đầu kỳ của từng tài khoản, các nghiệp vụ theo tháng với tài khoản đối ứng và số dư cuối kỳ.',
    'books.about.VN-S04a-DNN':
      'Sổ của thủ quỹ: tiền mặt thu, chi theo từng phiếu và số tồn quỹ.',
    'books.about.VN-S04b-DNN':
      'Sổ kế toán chi tiết tiền mặt: cùng số tiền, kèm tài khoản đối ứng của từng khoản thu, chi.',
    'books.about.VN-S05-DNN':
      'Tiền gửi vào, rút ra tại từng tài khoản ngân hàng và số còn lại.',
    'books.about.VN-S09-DNN':
      'Từng tài sản cố định: thời điểm đưa vào sử dụng, nguyên giá, khấu hao, thời điểm và lý do ghi giảm.',
    'books.about.VN-S12-DNN':
      'Số phải thu từng người mua và phải trả từng người bán, theo từng nghiệp vụ, kèm số dư.',
    'books.name.VN-S03a-DNN': 'Sổ Nhật ký chung',
    'books.about.VN-S13-DNN':
      'Số mỗi khách hàng còn nợ và số còn nợ mỗi nhà cung cấp bằng ngoại tệ, từng bút toán, bằng nguyên tệ và quy ra đồng.',
    'books.about.VN-S14-DNN':
      'Các khoản phải thu, phải trả khác bằng ngoại tệ (tạm ứng, ký quỹ, phải thu, phải trả khác), bằng nguyên tệ và quy ra đồng.',
    'books.name.VN-S03b-DNN': 'Sổ Cái (dùng cho hình thức Nhật ký chung)',
    'books.name.VN-S04a-DNN': 'Sổ quỹ tiền mặt',
    'books.name.VN-S04b-DNN': 'Sổ kế toán chi tiết quỹ tiền mặt',
    'books.name.VN-S05-DNN': 'Sổ tiền gửi ngân hàng',
    'books.name.VN-S09-DNN': 'Sổ tài sản cố định',
    'books.name.VN-S12-DNN': 'Sổ chi tiết thanh toán với người mua (người bán)',
    'books.col.postingDate': 'Ngày, tháng ghi sổ',
    'books.name.VN-S13-DNN':
      'Sổ chi tiết thanh toán với người mua (người bán) bằng ngoại tệ',
    'books.name.VN-S14-DNN':
      'Sổ theo dõi thanh toán bằng ngoại tệ',
    'books.col.number': 'Số hiệu',
    'books.col.date': 'Ngày, tháng',
    'books.col.description': 'Diễn giải',
    'books.col.postedToLedger': 'Đã ghi Sổ Cái',
    'books.col.journalLine': 'STT dòng',
    'books.col.journalPage': 'Trang sổ',
    'books.col.account': 'Tài khoản',
    'books.col.contraAccount': 'TK đối ứng',
    'books.col.discountTerm': 'Thời hạn được chiết khấu',
    'books.col.debit': 'Nợ',
    'books.col.credit': 'Có',
    'books.col.voucherDate': 'Ngày, tháng chứng từ',
    'books.col.receipt': 'Thu',
    'books.col.payment': 'Chi',
    'books.col.in': 'Thu',
    'books.col.out': 'Chi',
    'books.col.deposited': 'Thu (gửi vào)',
    'books.col.withdrawn': 'Chi (rút ra)',
    'books.col.balance': 'Số dư',
    'books.col.note': 'Ghi chú',
    'books.col.seq': 'Số TT',
    'books.col.assetName': 'Tên, đặc điểm, ký hiệu TSCĐ',
    'books.col.madeIn': 'Nước sản xuất',
    'books.col.inServiceMonth': 'Tháng, năm đưa vào sử dụng',
    'books.col.assetCode': 'Số hiệu TSCĐ',
    'books.col.cost': 'Nguyên giá TSCĐ',
    'books.col.depreciationRate': 'Tỷ lệ (%) khấu hao',
    'books.col.annualDepreciation': 'Mức khấu hao',
    'books.col.depreciationToDecrease':
      'Khấu hao đã tính đến khi ghi giảm TSCĐ',
    'books.col.decreaseReason': 'Lý do giảm TSCĐ',
    'books.group.voucher': 'Chứng từ',
    'books.col.exchangeRate':
      'Tỷ giá hối đoái',
    'books.col.foreignCurrency':
      'Ngoại tệ',
    'books.col.inDong':
      'Quy ra VNĐ',
    'books.group.voucherNumber': 'Số hiệu chứng từ',
    'books.group.movements': 'Số phát sinh',
    'books.group.amount': 'Số tiền',
    'books.group.generalJournal': 'Nhật ký chung',
    'books.group.depreciation': 'Khấu hao',
    'books.group.increase': 'Ghi tăng TSCĐ: Chứng từ',
    'books.group.decrease': 'Ghi giảm TSCĐ: Chứng từ',
    'credentials.read.book': 'Sổ kế toán {book}',
    'books.group.movementsDebit':
      'Số phát sinh Nợ',
    'books.group.movementsCredit':
      'Số phát sinh Có',
    'books.group.balanceDebit':
      'Số dư Nợ',
    'books.group.balanceCredit':
      'Số dư Có',
    'credentials.read.bookPdf': 'Sổ kế toán {book} (PDF)',
    // task 103p (issue 103 round 4): US payroll taxes.
    'nav.payrollTaxes': 'Thuế tiền lương (Mỹ)',
    'payrollTaxes.title': 'Thuế tiền lương (Mỹ)',
    'payrollTaxes.preview': 'Bản xem trước từ sổ sách, chưa nộp tờ khai hay nộp thuế. Người lập thuế tại Mỹ xem lại trước khi nộp Form 941 hoặc nộp tiền: Pacioli không bao giờ nộp tờ khai hay nộp tiền.',
    'payrollTaxes.previewYear': 'Bản xem trước từ sổ sách, chưa nộp tờ khai hay nộp tiền. Người lập thuế tại Mỹ kiểm tra trước khi nộp Form 940 hoặc các W-2 và W-3, hay trước khi nộp tiền: Pacioli không bao giờ tự nộp.',
    'payrollTaxes.noFuta': 'Không có Form 940: công ty này dùng hệ thống tài khoản phi lợi nhuận, dành cho tổ chức 501(c)(3), và tổ chức 501(c)(3) không phải nộp FUTA, nên Pacioli không tính. Tổ chức 501(c) loại khác phải nộp FUTA và chưa được hỗ trợ.',
    'payrollTaxes.quarter': 'Quý',
    'payrollTaxes.quarterName': 'Quý {quarter}',
    'payrollTaxes.stated': 'Lịch nộp tiền của bạn',
    'payrollTaxes.statedNone': 'Theo sổ sách',
    'payrollTaxes.statedHelp': 'Chỉ cần khi sổ sách không có từ ngày 1/7 của hai năm trước (kỳ xem lại). Không được lưu: chỉ nằm trong địa chỉ của trang này.',
    'payrollTaxes.show': 'Xem',
    'payrollTaxes.needsStated': 'Sổ sách không đủ xa để biết nộp hằng tháng hay nửa tuần. Hãy chọn lịch nộp tiền ở trên để xem hạn nộp và các khoản nộp trễ.',
    'payrollTaxes.refused.notUs': 'Thuế tiền lương ở đây dành cho công ty tại Mỹ.',
    'payrollTaxes.refused.year': 'Thuế suất tiền lương Mỹ của năm đó chưa có trong Pacioli, nên không hiển thị gì. Chúng được thêm từ Publication 15 của năm đó.',
    'payrollTaxes.heading': 'Quý {quarter} năm {year}',
    'payrollTaxes.what': 'Tiền lương trả từ {from} đến {to}, bằng đô la Mỹ, theo ngày trả lương.',
    'payrollTaxes.scheduleTitle': 'Khi nào phải nộp thuế',
    'payrollTaxes.schedule.monthly': 'Hằng tháng',
    'payrollTaxes.schedule.semiweekly': 'Nửa tuần',
    'payrollTaxes.schedule.unknown': 'Chưa biết',
    'payrollTaxes.why.lookbackMonthly': 'Hằng tháng: thuế {amount} trong kỳ xem lại ({from} – {to}) không quá 50.000 USD (IRS Publication 15).',
    'payrollTaxes.why.lookbackSemiweekly': 'Nửa tuần: thuế {amount} trong kỳ xem lại ({from} – {to}) vượt 50.000 USD (IRS Publication 15).',
    'payrollTaxes.why.statedMonthly': 'Hằng tháng, theo bạn nêu: sổ sách không có từ {from}.',
    'payrollTaxes.why.statedSemiweekly': 'Nửa tuần, theo bạn nêu: sổ sách không có từ {from}.',
    'payrollTaxes.why.carried': 'Nửa tuần: thuế đạt 100.000 USD trong một kỳ nộp năm {year}, nên năm nay công ty vẫn nộp nửa tuần.',
    'payrollTaxes.why.unknown': 'Sổ sách không có từ {from}, nên không thể đọc lịch nộp từ đó.',
    'payrollTaxes.why.nextDay': 'Thuế đạt 100.000 USD vào {days}: phải nộp vào ngày làm việc kế tiếp.',
    'payrollTaxes.why.nextDaySwitch': 'Thuế đạt 100.000 USD vào {days}: phải nộp vào ngày làm việc kế tiếp, và công ty nộp nửa tuần từ {since} cho phần còn lại của năm {year} và cả năm {next}.',
    'payrollTaxes.schedule.switch': "Hằng tháng đến {until}, nửa tuần từ {since}",
    'payrollTaxes.why.switched': "Thuế đạt 100.000 USD vào {day}, nên công ty nộp nửa tuần từ {since} cho phần còn lại của năm {year} và cả năm {next} (thuế của ngày đó phải nộp vào ngày làm việc kế tiếp).",
    'payrollTaxes.why.before': 'Trước đó, {why}',
    'payrollTaxes.why.nextDayLater': 'Sau đó trong năm {year}, thuế đạt 100.000 USD vào {days} (phải nộp vào ngày làm việc kế tiếp), và công ty nộp nửa tuần từ {since} cho phần còn lại của năm {year} và cả năm {next}.',
    'payrollTaxes.priorZero': "Quý trước ({prior}) không có thuế. Pacioli không coi đó là dưới 2.500 USD; nếu người lập thuế coi như vậy, thuế quý này có thể nộp cùng tờ khai và không khoản nào bị trễ.",
    'payrollTaxes.pastDue': "Còn chưa nộp của {quarter}: {amount} đã quá hạn.",
    'payrollTaxes.pastDueOpen': "Mở {quarter}",
    'payrollTaxes.duesTitle': 'Các khoản phải nộp',
    'payrollTaxes.duesNotFiled': 'Từ các khoản nộp trong sổ sách: bản xem trước, không phải ghi nhận của IRS.',
    'payrollTaxes.noDues': 'Quý này không có thuế Form 941.',
    'payrollTaxes.noDuesUnknown': 'Chưa có hạn nộp cho đến khi biết lịch nộp.',
    'payrollTaxes.noPenalty': 'Không tính tiền phạt, và quy tắc thiếu nhỏ của IRS (100 USD hoặc 2%) không được áp dụng: do người lập thuế quyết định.',
    'payrollTaxes.col.wagesPaid': 'Ngày trả lương',
    'payrollTaxes.col.due': 'Hạn nộp',
    'payrollTaxes.col.amount': 'Số thuế',
    'payrollTaxes.col.state': 'Đã nộp',
    'payrollTaxes.kind.monthly': 'Nộp hằng tháng',
    'payrollTaxes.kind.semiweekly': 'Nộp nửa tuần',
    'payrollTaxes.kind.next-day': '100.000 USD: ngày làm việc kế tiếp',
    'payrollTaxes.kind.with-return': 'Dưới 2.500 USD: có thể nộp cùng tờ khai',
    'payrollTaxes.status.paid': 'Đã nộp đúng hạn',
    'payrollTaxes.status.late': 'Nộp trễ {days} ngày, vào {paidOn}',
    'payrollTaxes.status.short': 'Thiếu: đã nộp {paid}, quá hạn {days} ngày',
    'payrollTaxes.status.unpaid': 'Chưa nộp, quá hạn {days} ngày',
    'payrollTaxes.status.open': 'Chưa đến hạn',
    'payrollTaxes.status.none': 'Không phải nộp',
    'payrollTaxes.formTitle': 'Form 941 quý {quarter} năm {year}, bản xem trước',
    'payrollTaxes.col.line': 'Dòng',
    'payrollTaxes.col.wages': 'Tiền lương',
    'payrollTaxes.col.tax': 'Số tiền',
    'payrollTaxes.line.1': 'Số nhân viên được trả lương trong kỳ có ngày 12 của tháng cuối quý',
    'payrollTaxes.line.2': 'Tiền lương, tiền boa và khoản trả khác',
    'payrollTaxes.line.3': 'Thuế thu nhập liên bang đã khấu trừ',
    'payrollTaxes.line.5a': 'Tiền lương chịu thuế An sinh xã hội (12,4%)',
    'payrollTaxes.line.5b': 'Tiền boa chịu thuế An sinh xã hội (12,4%)',
    'payrollTaxes.line.5c': 'Tiền lương và tiền boa chịu thuế Medicare (2,9%)',
    'payrollTaxes.line.5d': 'Tiền lương chịu thuế Medicare bổ sung (0,9%)',
    'payrollTaxes.line.5e': 'Thuế An sinh xã hội và Medicare',
    'payrollTaxes.line.5f': 'Thuế theo Mục 3121(q) trên tiền boa chưa khai',
    'payrollTaxes.line.6': 'Tổng thuế trước điều chỉnh',
    'payrollTaxes.line.7': 'Phần lẻ xu',
    'payrollTaxes.line.8': 'Tiền lương nghỉ ốm',
    'payrollTaxes.line.9': 'Tiền boa và bảo hiểm nhân thọ nhóm',
    'payrollTaxes.line.10': 'Tổng thuế sau điều chỉnh',
    'payrollTaxes.line.11': 'Tín dụng thuế tiền lương cho doanh nghiệp nhỏ',
    'payrollTaxes.line.12': 'Tổng thuế sau tín dụng',
    'payrollTaxes.line.13': 'Số đã nộp cho quý này',
    'payrollTaxes.line.14': 'Số còn phải nộp',
    'payrollTaxes.line.15a': 'Số nộp thừa',
    'payrollTaxes.balanceDue': 'Số còn phải nộp theo sổ sách: {amount}. Bản xem trước, chưa nộp: chỉ nộp sau khi người lập thuế kiểm tra.',
    'payrollTaxes.overpaid': 'Nộp thừa theo sổ sách: {amount}. Bản xem trước, chưa nộp: người lập thuế quyết định hoàn lại hay chuyển sang kỳ sau.',
    'payrollTaxes.balanceNone': 'Theo sổ sách không còn phải nộp và không nộp thừa. Bản xem trước, chưa nộp: người lập thuế kiểm tra.',
    'payrollTaxes.w3.notPerPerson': 'Không có số liệu theo từng người: W-2 của mỗi nhân viên do nhà cung cấp dịch vụ lương giữ.',
    'payrollTaxes.w3.tie.box_2_runs.off': 'Ô 2 theo sổ cái ({actual}) lệch với thuế liên bang khấu trừ trong các kỳ lương ({expected}) là {difference}: có bút toán ngoài kỳ lương.',
    'payrollTaxes.w3.tie.box_2_runs.ok': 'Ô 2 ({actual}) bằng thuế liên bang đã khấu trừ trong các kỳ lương.',
    'payrollTaxes.w3.tie.off': 'Ô {box} ({actual}) lệch với bốn Form 941 ({expected}) là {difference}.',
    'payrollTaxes.w3.tie.ok': 'Ô {box} ({actual}) khớp với bốn Form 941.',
    'payrollTaxes.w3.tiesTitle': 'W-3 đối chiếu với bốn Form 941',
    'payrollTaxes.w3.localityRow': '{locality}: tiền lương địa phương (ô 18) {wages}; thuế thu nhập địa phương (ô 19) {tax}',
    'payrollTaxes.w3.stateRow': '{state}: tiền lương tiểu bang (ô 16) {wages}; thuế thu nhập tiểu bang (ô 17) {tax}',
    'payrollTaxes.w3.cUnknown': 'Không rõ: công ty không lưu tổng theo nhân viên (một lựa chọn trên bảng ánh xạ lương).',
    'payrollTaxes.w3.box.c': 'Tổng số Form W-2',
    'payrollTaxes.w3.box.7': 'Tiền boa chịu thuế An sinh xã hội',
    'payrollTaxes.w3.box.6': 'Thuế Medicare đã khấu trừ',
    'payrollTaxes.w3.box.5': 'Tiền lương và tiền boa chịu thuế Medicare',
    'payrollTaxes.w3.box.4': 'Thuế An sinh xã hội đã khấu trừ',
    'payrollTaxes.w3.box.3': 'Tiền lương chịu thuế An sinh xã hội',
    'payrollTaxes.w3.box.2': 'Thuế thu nhập liên bang đã khấu trừ',
    'payrollTaxes.w3.box.1': 'Tiền lương, tiền boa, thu nhập khác',
    'payrollTaxes.w3.col.box': 'Ô',
    'payrollTaxes.w3.what': 'Tổng cả năm từ các kỳ lương và sổ cái; từng W-2 là của nhà cung cấp dịch vụ lương. Bản xem trước, chưa nộp.',
    'payrollTaxes.w3.title': 'Tổng W-3 năm {year}',
    'payrollTaxes.f940.tie.states.off': 'Các kỳ lương không thuộc tiểu bang nào: {runs}, với {wages} tiền lương FUTA. Dòng 11 bỏ qua chúng.',
    'payrollTaxes.f940.tie.states.ok': 'Tiền lương FUTA của mỗi kỳ lương thuộc một tiểu bang.',
    'payrollTaxes.f940.tie.bases.off': 'Một kỳ lương thiếu tổng lương hoặc tiền lương FUTA, nên dòng 3 và 7 bỏ qua nó. Hãy nhập lại kỳ lương đó với các cột này.',
    'payrollTaxes.f940.tie.bases.ok': 'Mọi kỳ lương đều có tổng lương và tiền lương FUTA.',
    'payrollTaxes.f940.tie.outside_runs.off': '{actual} được ghi vào FUTA phải trả ngoài các kỳ lương đã nhập, nên tiền lương của nó không có ở dòng 3 và 7. Hãy kiểm tra bút toán đó.',
    'payrollTaxes.f940.tie.outside_runs.ok': 'Mọi khoản trích vào FUTA phải trả đều từ kỳ lương đã nhập.',
    'payrollTaxes.f940.tie.futa_runs.off': 'Bút toán của các kỳ lương vào FUTA phải trả ({actual}) lệch với cột FUTA của chúng ({expected}) là {difference}.',
    'payrollTaxes.f940.tie.futa_runs.ok': 'Bút toán của các kỳ lương vào FUTA phải trả ({actual}) bằng cột FUTA của chúng.',
    'payrollTaxes.f940.tie.futa_account.short': 'Tài khoản FUTA phải trả thiếu đúng bằng phần giảm tín dụng (dòng 11, {amount}): nhà cung cấp dịch vụ lương chỉ trích FUTA 0,6%. Hãy trích thêm {amount} bằng bút toán nhật ký (chi phí thuế lương / FUTA phải trả) và nộp cùng thuế FUTA quý 4.',
    'payrollTaxes.f940.tie.futa_account.off': 'Dòng 12 ({expected}) lệch với số ghi vào tài khoản FUTA phải trả ({actual}) là {difference}.',
    'payrollTaxes.f940.tie.futa_account.ok': 'Dòng 12 ({expected}) bằng số ghi vào tài khoản FUTA phải trả trong năm.',
    'payrollTaxes.f940.tiesTitle': 'Form 940 đối chiếu với sổ sách',
    'payrollTaxes.status.carried': 'Chuyển sang quý sau (từ 500 USD trở xuống)',
    'payrollTaxes.f940.col.amountDue': 'Phải nộp',
    'payrollTaxes.f940.col.carriedIn': 'Chuyển từ quý trước',
    'payrollTaxes.f940.col.liability': 'Nghĩa vụ',
    'payrollTaxes.f940.depositsWhat': 'Thuế FUTA của một quý từ 500 USD trở xuống được chuyển sang quý sau; khoản nộp quý 4 gồm cả phần giảm tín dụng (Schedule A). Bản xem trước, chưa nộp.',
    'payrollTaxes.f940.depositsTitle': 'Nộp thuế FUTA theo quý',
    'payrollTaxes.f940.part5': 'Phần 5: nghĩa vụ thuế FUTA theo quý (dòng 12 trên 500 USD)',
    'payrollTaxes.f940.unallocatedRow': '{run}: tiền lương FUTA {wages}; tiểu bang: {states}',
    'payrollTaxes.f940.unallocatedDo': 'Hãy nhập lại kỳ lương đó thành một kỳ lương cho mỗi tiểu bang, hoặc gửi người lập thuế tiền lương FUTA của từng tiểu bang để lập Schedule A.',
    'payrollTaxes.note.w2_runs_without_totals': 'Chỉ {kept} trong {total} kỳ lương của năm có lưu tổng theo nhân viên ({runs} thì không: nhập trước khi công ty chọn lưu, hoặc qua bảng ánh xạ không lưu), nên các W-2 cộng lại không bằng W-3.',
    'payrollTaxes.note.holidays_unknown': 'Hạn nộp trong năm {years} chỉ được dời qua cuối tuần: Pacioli chưa có ngày nghỉ lễ của năm đó. Hãy kiểm tra ngày này với người lập thuế.',
    'payrollTaxes.note.f940_credit_reduction': 'Mức giảm tín dụng ({rates}) theo danh sách của Bộ Lao động Mỹ cho năm {year}. Khoản này nộp cùng kỳ nộp quý 4 và được tính vào quý 4 ở Phần 5.',
    'payrollTaxes.note.f940_early_deposits': 'Khoản nộp {amount} vào FUTA phải trả trước ngày {before} không trả thuế FUTA của năm nào trước đó, nên dòng 13 không tính. Nếu trong đó có khoản nộp thừa được chuyển sang năm nay, hãy tự cộng vào.',
    'payrollTaxes.f940.nothingDue': 'Không phải nộp',
    'payrollTaxes.f940.asLine4': 'Như dòng 4.',
    'payrollTaxes.f940.unallocated': 'Các kỳ lương này có tiền lương FUTA ở cột của nhiều tiểu bang, hoặc không ở cột nào, nên không thuộc tiểu bang nào và dòng 11 bỏ qua chúng.',
    'payrollTaxes.f940.scheduleARow': '{state}: tiền lương FUTA {wages} × {rate} = {amount}',
    'payrollTaxes.f940.scheduleA': 'Schedule A (Form 940): giảm tín dụng theo tiểu bang',
    'payrollTaxes.f940.overpaid': 'Số nộp thừa theo sổ sách (dòng 15): {amount}. Bản xem trước, chưa nộp: người lập thuế quyết định hoàn lại hay chuyển sang tờ khai sau.',
    'payrollTaxes.f940.balanceDue': 'Số còn phải nộp theo sổ sách (dòng 14): {amount}, nộp cùng kỳ nộp quý 4. Bản xem trước, chưa nộp: chỉ nộp sau khi người lập thuế kiểm tra.',
    'payrollTaxes.f940.line6Here': 'Ở đây: dòng 3 trừ dòng 7 (tiền lương FUTA của nhà cung cấp dịch vụ lương), vì dòng 4 và 5 không có trong sổ sách.',
    'payrollTaxes.w3.boxes8to14': 'Ô 8 đến 14 (tiền boa phân bổ, chăm sóc người phụ thuộc, kế hoạch không đủ điều kiện, mã ô 12, ô 13, ô 14) cần phúc lợi của từng nhân viên: đó là phần của nhà cung cấp dịch vụ lương.',
    'payrollTaxes.f940.line910Here': 'Ở đây là 0: Pacioli giả định mọi tiền lương FUTA đều chịu thuế thất nghiệp tiểu bang và đã nộp đúng hạn; Pacioli không giữ tờ khai tiểu bang. Người lập thuế xác nhận điều này.',
    'payrollTaxes.f940.noAccount': 'Không có Form 940: hệ thống tài khoản này không có tài khoản FUTA phải trả. Nếu công ty nộp FUTA, hãy thêm tài khoản đó và ánh xạ FUTA của các kỳ lương vào nó.',
    'payrollTaxes.f940.line1bYes': 'Có: kèm Schedule A (Form 940)',
    'payrollTaxes.f940.line2Yes': 'Có: kèm Schedule A (Form 940)',
    'payrollTaxes.f940.notInBooks': 'Không có trong sổ sách: cần số liệu cả năm của từng nhân viên (khoản được miễn, phần vượt 7.000 USD). Người lập thuế điền dòng này.',
    'payrollTaxes.f940.line.17': 'Tổng nghĩa vụ thuế trong năm (dòng 16a + 16b + 16c + 16d = dòng 17)',
    'payrollTaxes.f940.line.16d': 'Quý 4 (01/10 – 31/12)',
    'payrollTaxes.f940.line.16c': 'Quý 3 (01/07 – 30/09)',
    'payrollTaxes.f940.line.16b': 'Quý 2 (01/04 – 30/06)',
    'payrollTaxes.f940.line.16a': 'Quý 1 (01/01 – 31/03)',
    'payrollTaxes.f940.line.15': 'Số nộp thừa (dòng 13 − dòng 12, nếu dòng 13 lớn hơn)',
    'payrollTaxes.f940.line.14': 'Số còn phải nộp (dòng 12 − dòng 13, nếu dòng 12 lớn hơn)',
    'payrollTaxes.f940.line.13': 'Thuế FUTA đã nộp trong năm, kể cả số nộp thừa năm trước chuyển sang',
    'payrollTaxes.f940.line.12': 'Tổng thuế FUTA sau điều chỉnh (dòng 8 + 9 + 10 + 11)',
    'payrollTaxes.f940.line.11': 'Nếu áp dụng giảm tín dụng: tổng từ Schedule A (Form 940)',
    'payrollTaxes.f940.line.10': 'Nếu MỘT PHẦN tiền lương chịu thuế FUTA không chịu thuế thất nghiệp tiểu bang, hoặc đã nộp trễ thuế thất nghiệp tiểu bang',
    'payrollTaxes.f940.line.9': 'Nếu TOÀN BỘ tiền lương chịu thuế FUTA không chịu thuế thất nghiệp tiểu bang (dòng 7 × 0,054)',
    'payrollTaxes.f940.line.8': 'Thuế FUTA trước điều chỉnh (dòng 7 × 0,006)',
    'payrollTaxes.f940.line.7': 'Tổng tiền lương chịu thuế FUTA (dòng 3 − dòng 6)',
    'payrollTaxes.f940.line.6': 'Cộng (dòng 4 + dòng 5)',
    'payrollTaxes.f940.line.5': 'Tổng phần trả cho mỗi nhân viên vượt quá 7.000 USD',
    'payrollTaxes.f940.line.4': 'Khoản trả được miễn thuế FUTA',
    'payrollTaxes.f940.line.3': 'Tổng tiền trả cho mọi nhân viên',
    'payrollTaxes.f940.line.2': 'Nếu đã trả lương ở tiểu bang bị giảm tín dụng (credit reduction)',
    'payrollTaxes.f940.line.1b': 'Nếu phải nộp thuế thất nghiệp tiểu bang ở nhiều tiểu bang: chủ lao động nhiều tiểu bang',
    'payrollTaxes.f940.line.1a': 'Nếu chỉ phải nộp thuế thất nghiệp tiểu bang ở một tiểu bang: mã tiểu bang',
    'payrollTaxes.f940.col.amount': 'Số tiền',
    'payrollTaxes.f940.title': 'Form 940 năm {year} (FUTA)',
    'payrollTaxes.yearHeading': 'Năm {year}',
    'payrollTaxes.part.year': 'Năm (Form 940 và W-3)',
    'payrollTaxes.part.quarter': 'Quý (Form 941)',
    'payrollTaxes.part.label': 'Xem',
    'payrollTaxes.line16Title': 'Dòng 16: lịch nộp tiền trong quý',
    'payrollTaxes.box.under-2500': 'Dòng 12 dưới 2.500 USD (quý này hoặc quý trước) và không có ngày 100.000 USD: có thể nộp thuế cùng tờ khai.',
    'payrollTaxes.box.monthly': 'Nộp hằng tháng cho cả quý: số thuế theo tháng.',
    'payrollTaxes.box.semiweekly': 'Nộp nửa tuần trong một phần hoặc cả quý: Schedule B, số thuế theo ngày trả lương.',
    'payrollTaxes.box.unknown': 'Chưa biết cho đến khi biết lịch nộp: hiển thị cả tháng và ngày trả lương.',
    'payrollTaxes.tiesTitle': 'Có khớp với sổ sách không?',
    'payrollTaxes.tieOk': 'Khớp',
    'payrollTaxes.tieOff': 'Cần xem',
    'payrollTaxes.tie.line_3.ok': 'Dòng 3 ({actual}) bằng thuế liên bang đã khấu trừ trong các kỳ lương.',
    'payrollTaxes.tie.line_3.off': 'Bút toán dòng 3 ({actual}) lệch với thuế liên bang khấu trừ trong các kỳ lương ({expected}) là {difference}.',
    'payrollTaxes.tie.line_7.ok': 'An sinh xã hội và Medicare trong sổ ({actual}) khớp với dòng 5e trong mức làm tròn ({difference} ở dòng 7).',
    'payrollTaxes.tie.line_7.off': 'An sinh xã hội và Medicare trong sổ ({actual}) lệch với dòng 5e ({expected}) là {difference}: hơn mức làm tròn, hoặc một kỳ lương thiếu cột tiền lương.',
    'payrollTaxes.tie.outside_runs.ok': 'Mọi số tiền trên các tài khoản Form 941 đều từ kỳ lương đã nhập.',
    'payrollTaxes.tie.outside_runs.off': '{actual} được ghi vào tài khoản Form 941 ngoài kỳ lương đã nhập, nên tiền lương của nó không có ở dòng 2 và 5. Hãy kiểm tra các bút toán đó.',
    'payrollTaxes.tie.bases.ok': 'Mọi kỳ lương đều có cột tiền lương (liên bang, An sinh xã hội, Medicare).',
    'payrollTaxes.tie.bases.off': 'Một kỳ lương thiếu cột tiền lương, nên dòng 2 và 5 bỏ qua nó. Hãy nhập lại kỳ lương có cột tiền lương.',
    'payrollTaxes.notInBooks': 'Dòng 5f, 8, 9 và 11 bằng 0: không có trong sổ sách. Dòng 13 không cấn trừ số nộp thừa của quý trước.',
    'payrollTaxes.agenciesTitle': 'Số còn nợ, theo cơ quan',
    'payrollTaxes.noAgencies': 'Chưa có tài khoản thuế tiền lương: hãy thiết lập lương bằng mẫu us-payroll.',
    'payrollTaxes.col.agency': 'Cơ quan',
    'payrollTaxes.col.opening': 'Đầu kỳ',
    'payrollTaxes.col.accrued': 'Phát sinh',
    'payrollTaxes.col.paid': 'Đã nộp hoặc điều chỉnh',
    'payrollTaxes.col.owed': 'Còn nợ cuối kỳ',
    'payrollTaxes.agency.irs941': 'IRS: Form 941 (thuế thu nhập khấu trừ, An sinh xã hội, Medicare)',
    'payrollTaxes.agency.irs940': 'IRS: Form 940 (thất nghiệp liên bang, FUTA)',
    'payrollTaxes.agency.state': 'Tiểu bang: {code} (thất nghiệp và thuế thu nhập khấu trừ)',
    'payrollTaxes.agency.locality': 'Địa phương: {code} (thuế thu nhập khấu trừ)',
    'payrollTaxes.deposits': 'Đã nộp: {list}',
    'payrollTaxes.paidWhat': '“Đã nộp hoặc điều chỉnh” gồm các khoản nộp từ tài khoản ngân hàng hoặc tiền mặt và các điều chỉnh không qua tài khoản đó.',
    'payrollTaxes.read.form941': 'Form 941, quý {quarter} năm {year}',
    'payrollTaxes.read.schedule': 'Lịch nộp thuế tiền lương, năm {year}',
    'payrollTaxes.read.scheduleQuarter': 'Lịch nộp thuế tiền lương, quý {quarter} năm {year}',
    'payrollTaxes.read.liabilities': 'Thuế tiền lương còn nợ theo cơ quan',
    // issue 105 piece 105-7 (task f105): the Foundation page.
    'nav.foundation': 'Quỹ tư nhân',
    'foundation.title': 'Quỹ tư nhân',
    'foundation.intro':
      'Năm tài chính của quỹ tư nhân: số phải phân phối, giá trị khoản đầu tư cuối mỗi tháng, và các khoản tài trợ đã cấp.',
    'foundation.year': 'Năm tài chính',
    'foundation.notThisYear':
      'Năm {year} công ty này chưa phải là quỹ tư nhân; công ty là quỹ tư nhân từ {date}. Hãy chọn năm {firstYear} trở đi.',
    'foundation.recordedByYou': "Do bạn ghi, theo '{source}'",
    'foundation.recordedBy': "Do {name} ghi, theo '{source}'",
    'foundation.dist.title': 'Mức phân phối tối thiểu',
    'foundation.dist.headline':
      'Phải phân phối chậm nhất vào ngày {date}: {amount}',
    'foundation.dist.met':
      'Mức phân phối tối thiểu của {year} đã đạt: không cần phân phối thêm cho hạn {date}.',
    'foundation.dist.reason':
      '5% giá trị bình quân của khoản đầu tư và tiền mặt không dùng cho hoạt động từ thiện: {mir}{tax}; trừ số đã phân phối trong {year}, {distributed}.',
    'foundation.dist.reasonOwn':
      '5% giá trị bình quân của khoản đầu tư và tiền mặt không dùng cho hoạt động từ thiện: {mir}{tax}; trừ số đã phân phối trong {year} cho mức của chính {year}, {distributed} ({first} đầu tiên đã dùng cho mức của {last}).',
    'foundation.dist.reasonCarried':
      '5% giá trị bình quân của khoản đầu tư và tiền mặt không dùng cho hoạt động từ thiện: {mir}{tax}; trừ số đã phân phối trong {year}, {distributed}; trừ phân phối vượt mức chuyển từ các năm trước, {carried}.',
    'foundation.dist.reasonOwnCarried':
      '5% giá trị bình quân của khoản đầu tư và tiền mặt không dùng cho hoạt động từ thiện: {mir}{tax}; trừ số đã phân phối trong {year} cho mức của chính {year}, {distributed} ({first} đầu tiên đã dùng cho mức của {last}); trừ phân phối vượt mức chuyển từ các năm trước, {carried}.',
    'foundation.dist.shortYear':
      'Năm {year} là năm ngắn ({days} ngày), nên 5% được tính cho {days} trên {ofYear} ngày: {amount}.',
    'foundation.dist.yearInProgress':
      'Năm {year} chưa kết thúc: các số này dùng giá trị cuối tháng đến {month} và số đã phân phối đến nay.',
    'foundation.dist.cantYet':
      'Chưa thể tính mức phân phối tối thiểu: {clauses}.',
    'foundation.dist.clause.noMonth':
      'chưa có tháng nào của năm {year} kết thúc',
    'foundation.dist.clause.months': 'còn thiếu giá trị cho {months}',
    'foundation.dist.clause.allMonths':
      'còn thiếu giá trị cho mọi tháng của năm {year}',
    'foundation.dist.clause.allMonthsSoFar':
      'còn thiếu giá trị cho mọi tháng của năm {year} tính đến nay',
    'foundation.dist.clause.opening':
      'chưa biết số chưa phân phối của năm trước',
    'foundation.dist.clause.previous':
      'mức phân phối tối thiểu của năm {last} chưa tính được',
    'foundation.dist.clause.otherAssets': 'chưa biết tài sản khác (dòng 1c)',
    'foundation.dist.clause.debt': 'chưa biết nợ vay để đầu tư (dòng 2)',
    'foundation.dist.end.noMonth': 'Có thể tính khi {month} kết thúc.',
    'foundation.dist.end.previous':
      'Chọn {last} ở Năm tài chính để xem còn thiếu gì.',
    'foundation.dist.end.record': 'Chủ sở hữu ghi các số liệu này ở bên dưới.',
    'foundation.dist.end.recordOne': 'Chủ sở hữu ghi số liệu này ở bên dưới.',
    'foundation.dist.end.opening':
      'Hãy hỏi người lập hồ sơ thuế con số năm trước; chủ sở hữu ghi ở bên dưới.',
    'foundation.dist.end.openingMore':
      'Hãy hỏi người lập hồ sơ thuế con số năm trước; chủ sở hữu ghi ở bên dưới.',
    'foundation.warn.due':
      'Mức phân phối tối thiểu của {year} phải hoàn thành chậm nhất vào ngày {date}: {amount}. Đã phân phối: {distributed}; còn lại: {left}.',
    'foundation.warn.late':
      'Mức phân phối tối thiểu của {year} chưa được thực hiện đủ đến hết ngày {date}: còn {left} chưa phân phối. Có thể phải chịu thuế 30% trên số này. Hãy phân phối sớm nhất có thể và trao đổi với người lập hồ sơ thuế Mỹ của bạn.',
    'foundation.warn.expiring':
      '{amount} phân phối vượt mức từ {year} không thể dùng sau năm nay.',
    'foundation.figures.title': 'Mẫu 990-PF: số liệu từ người lập hồ sơ thuế',
    'foundation.figures.lead':
      'Năm {year}: các số liệu không có trong sổ sách. Người lập hồ sơ thuế cung cấp; chủ sở hữu ghi tại đây.',
    'foundation.figures.opening': 'Chuyển sang {year} từ {last}',
    'foundation.figures.undistributed': 'Thu nhập chưa phân phối của {last}',
    'foundation.figures.excess':
      'Phân phối vượt mức (trên mẫu: excess distributions carryover)',
    'foundation.figures.excessYear': 'Từ năm {year}',
    'foundation.figures.fromBooks': 'Theo số liệu năm {last} trong Pacioli.',
    'foundation.figures.otherAssets': 'Tài sản khác (dòng 1c)',
    'foundation.figures.debt': 'Nợ vay để đầu tư (dòng 2)',
    'foundation.figures.amount': 'Số tiền',
    'foundation.figures.source': 'Nguồn',
    'foundation.figures.sourceExample':
      'Bảng tính của người lập hồ sơ thuế cho tờ khai {year}',
    'foundation.figures.confirm': 'Ghi số liệu này',
    'foundation.figures.recorded': '{amount} · {by}',
    'foundation.figures.saved': 'Đã ghi cho năm {year}: {label}, {amount}.',
    'foundation.figures.ownerRecords':
      'Chủ sở hữu ghi các số liệu này, theo người lập hồ sơ thuế.',
    'foundation.figures.needAmount': 'Nhập số tiền, ví dụ 3200.00.',
    'foundation.figures.belowZero': 'Không thể nhỏ hơn 0,00.',
    'foundation.figures.needSource': 'Hãy ghi nguồn.',
    'foundation.figures.reason': 'Số liệu Mẫu 990-PF từ người lập hồ sơ thuế',
    'foundation.values.title': 'Giá trị khoản đầu tư',
    'foundation.values.lead':
      'Giá trị cuối mỗi tháng, theo sao kê của bên lưu ký. Mức phân phối tối thiểu cần giá trị của mọi tháng.',
    'foundation.values.gap':
      'Chưa ghi giá trị cho {month}. Mức phân phối tối thiểu cần giá trị của mọi tháng.',
    'foundation.values.nothingHeld':
      '{month}: không tài khoản đầu tư nào nắm giữ gì, nên không cần giá trị.',
    'foundation.values.record': 'Ghi giá trị',
    'foundation.values.change': 'Sửa giá trị',
    'foundation.values.formTitle': 'Giá trị {month} theo sao kê của bên lưu ký',
    'foundation.values.valueAt': 'Giá trị ngày {date}',
    'foundation.values.source': 'Nguồn',
    'foundation.values.sourceExample': 'Sao kê bên lưu ký A, tháng 1/2026',
    'foundation.values.confirm': 'Ghi các giá trị này',
    'foundation.values.cancel': 'Hủy',
    'foundation.values.partly':
      'Đã ghi {n} giá trị trước khi giá trị này bị từ chối:',
    'foundation.values.ownerRecords':
      'Chủ sở hữu ghi các giá trị theo sao kê của bên lưu ký.',
    'foundation.values.needOne':
      'Nhập giá trị và nguồn cho ít nhất một tài khoản.',
    'foundation.values.needSource': 'Hãy ghi nguồn giá trị của {account}.',
    'foundation.values.needValue': 'Nhập giá trị của {account}.',
    'foundation.values.notAmount':
      '{value} không phải là số tiền, ví dụ 412000.00.',
    'foundation.values.belowZero': 'Giá trị không thể nhỏ hơn 0,00.',
    'foundation.values.reason':
      'Giá trị khoản đầu tư theo sao kê của bên lưu ký',
    'foundation.grants.title': 'Tài trợ đã cấp',
    'foundation.grants.lead': 'Tất cả khoản tài trợ đã cấp đến nay.',
    'foundation.grants.line':
      'Duyệt {date} · {amount} · đã chi {paid} · còn {left}',
    'foundation.grants.reduced': 'giảm {amount}',
    'foundation.grants.waiting': '{amount} đang chờ phê duyệt',
    'foundation.grants.awaiting':
      'Hội đồng duyệt {date} · {amount} · chưa được tính: bút toán cam kết chưa được ghi sổ',
    'foundation.grants.rejected':
      'Hội đồng duyệt {date} · {amount} · bút toán cam kết đã bị từ chối nên không được tính. Hãy nhờ agent của bạn hủy bản nháp (việc này xóa khoản tài trợ), và lập lại khoản tài trợ nếu quyết định của hội đồng vẫn giữ nguyên.',
    'foundation.grants.rejectedViewer':
      'Hội đồng duyệt {date} · {amount} · bút toán cam kết đã bị từ chối nên không được tính.',
    'foundation.grants.history': 'Lịch sử',
    'foundation.grants.hideHistory': 'Ẩn lịch sử',
    'foundation.grants.historyOf': 'Lịch sử, {grantee}',
    'foundation.grants.hideHistoryOf': 'Ẩn lịch sử, {grantee}',
    'foundation.grants.none':
      'Chưa ghi khoản tài trợ đã cấp nào. Khi hội đồng duyệt một khoản tài trợ, hãy nhờ agent của bạn ghi lại; bút toán cam kết sẽ được gửi để bạn phê duyệt.',
    'foundation.grants.noneViewer': 'Chưa ghi khoản tài trợ đã cấp nào.',
    'foundation.entry.kind.commitment': 'Cam kết',
    'foundation.entry.kind.payment': 'Thanh toán',
    'foundation.entry.kind.reduction': 'Giảm',
    'foundation.entry.state.posted': 'đã ghi sổ',
    'foundation.entry.state.waiting': 'đang chờ phê duyệt',
    'foundation.entry.state.cancelled': 'đã hủy, không tính',
    'foundation.entry.state.recorded':
      'đã ghi nhận, không có bút toán (không ghi khoản phải trả nào)',
    'foundation.figures.otherAssetsHint.other':
      '{accounts} có số dư. Người lập hồ sơ thuế quyết định phần nào được tính vào mức tối thiểu và phần nào dùng cho hoạt động từ thiện. Ghi con số của họ, hoặc 0.',
    'foundation.figures.debtHint.other':
      '{accounts} có số dư, nên chưa biết khoản nợ vay để mua khoản đầu tư. Ghi con số của người lập hồ sơ thuế, hoặc 0 nếu không khoản nào dùng để đầu tư.',
    'foundation.values.valued.other':
      '{month}: mọi tài khoản đầu tư đều có giá trị ({count} tài khoản, {total}).',
    'foundation.values.missingOne':
      '{month}: chưa ghi giá trị cho {accounts}, tài khoản có khoản đầu tư trong tháng đó.',
    'foundation.values.missingMany':
      '{month}: chưa ghi giá trị cho {accounts}, các tài khoản đều có khoản đầu tư trong tháng đó.',
    'foundation.values.noBalance.other':
      '{accounts} không có số dư trong sổ sách tháng đó, nên không cần giá trị.',
    'foundation.values.saved.other': 'Đã ghi cho {date}: {count} giá trị.',
    'foundation.grants.headline.other':
      '{count} khoản tài trợ đã cấp: {approved} đã duyệt, {paid} đã chi, còn phải chi {left}.',
    'foundation.grants.headlineReduced.other':
      '{count} khoản tài trợ đã cấp: {approved} đã duyệt, {paid} đã chi, {reduced} đã giảm, còn phải chi {left}.',
    'foundation.grants.awaitingMore.other':
      '; thêm {count} khoản đang chờ duyệt bút toán cam kết nên chưa được tính.',
    // PRODUCTUX-3 S2-1, S3-4, S4-1: rejected commitments, "Change this figure", the tax clause.
    'foundation.grants.rejectedMore.other':
      '; thêm {count} khoản không được tính vì bút toán cam kết đã bị từ chối',
    'foundation.grants.onlyRejected.other':
      '{count} khoản tài trợ đã cấp không được tính vì bút toán cam kết đã bị từ chối.',
    'foundation.entry.state.rejected': 'đã bị từ chối',
    'foundation.figures.change': 'Sửa số liệu này',
    'foundation.dist.taxClause': '; trừ thuế trên thu nhập đầu tư ròng, {tax}',
    'foundation.grants.onlyAwaiting.other':
      '{count} khoản tài trợ đang chờ duyệt bút toán cam kết nên chưa được tính.',
    // task k113 (issue 113 C7): a cooperative's owner pages.
    'coop.check.title':
      'Lưu ý về hợp tác xã (bản xem trước)',
    'coop.check.intro':
      'Được kiểm tra khi yêu cầu phê duyệt. Các lưu ý này không chặn việc phê duyệt và không thuộc nội dung bạn ký: hãy đọc trước khi quyết định.',
    'coop.check.status.listed':
      'Cần xem',
    'coop.check.status.clear':
      'Ổn',
    'coop.check.status.notChecked':
      'Chưa kiểm tra',
    'coop.check.rule':
      'Luật Hợp tác xã 2023, Điều {articles}',
    'coop.check.name.memberCap':
      'Tỷ lệ vốn góp của {party}',
    'coop.check.name.associatesCap':
      'Tỷ lệ vốn góp của thành viên liên kết',
    'coop.check.name.foreignCap':
      'Thành viên có vốn đầu tư nước ngoài',
    'coop.check.name.art90':
      'Trả lại vốn góp',
    'coop.check.name.transferRule':
      'Chuyển nhượng vốn góp giữa các thành viên',
    'coop.check.name.indivisibleDisposal':
      'Tài sản không chia {asset}',
    'coop.kindIn.cooperative':
      'hợp tác xã',
    'coop.kindIn.union':
      'liên hiệp hợp tác xã',
    'coop.check.memberCap.above':
      '{party} sẽ nắm {percent} vốn đã góp, vượt mức {limit} một thành viên được góp trong {kind}.',
    'coop.check.memberCap.within':
      '{party} sẽ nắm {percent} vốn đã góp. Một thành viên được góp tối đa {limit}.',
    'coop.check.associatesCap.above':
      'Các thành viên liên kết góp vốn sẽ cùng nắm {percent}, vượt mức {limit} họ được cùng nắm.',
    'coop.check.associatesCap.within':
      'Các thành viên liên kết góp vốn sẽ cùng nắm {percent}. Họ được cùng nắm tối đa {limit}.',
    'coop.check.capEnding':
      'Vốn điều lệ còn gồm cả vốn đã cam kết nhưng chưa góp, phần mà Pacioli không biết: hãy đối chiếu tỷ lệ này trước khi phê duyệt.',
    'coop.check.foreignCap':
      'Các thành viên có vốn đầu tư nước ngoài được cùng nắm tối đa {limit}. Pacioli không ghi nhận thành viên nào có vốn đầu tư nước ngoài, nên chưa kiểm tra mức này. Nếu có thành viên có vốn đầu tư nước ngoài, hãy nhờ kế toán của bạn kiểm tra mức này.',
    'coop.check.art90.lead':
      'Chỉ phê duyệt khi thành viên đã hoàn thành nghĩa vụ tài chính với hợp tác xã.',
    'coop.check.art90.owes':
      'Ngày {date}, {party} còn nợ hợp tác xã {amount} trên các hóa đơn chưa thanh toán và các khoản khác chưa tất toán.',
    'coop.check.art90.owed':
      'Ngày {date}, hợp tác xã còn nợ {party} {amount}.',
    'coop.check.art90.nothing':
      'Ngày {date}, giữa {party} và hợp tác xã không có khoản nào chưa tất toán trên các tài khoản phải thu và phải trả.',
    'coop.check.art90.only':
      'Pacioli chỉ xem được các tài khoản này, nên hãy hỏi kế toán của bạn về các nghĩa vụ khác, như khoản vay.',
    'coop.check.transferRule':
      'Từ {from} sang {to}: chỉ phê duyệt nếu điều lệ cho phép thành viên chuyển nhượng vốn góp cho nhau. Pacioli không tìm thấy quy định nào trong Luật Hợp tác xã 2023 về chuyển nhượng vốn góp giữa các thành viên, nên hãy hỏi kế toán của bạn cách xử lý.',
    'coop.check.indivisibleDisposal':
      'Bán hoặc thanh lý tài sản không chia cần được Đại hội thành viên chấp thuận (Điều 88): chỉ phê duyệt khi Đại hội thành viên đã chấp thuận. Tiền thu được chuyển vào quỹ đầu tư phát triển không chia (Điều 84).',
    'coop.check.indivisibleDisposal.notInFund':
      'Bản nháp này đưa tiền thu được vào {account}, không vào quỹ.',
    'coop.check.serverWords':
      'Theo lời tiếng Anh của Pacioli:',
    'field.memberTransaction':
      'Giao dịch với',
    'coop.business.internal':
      'thành viên (nội bộ)',
    'coop.business.external':
      'bên ngoài (không phải thành viên)',
    'mb.notMembers':
      'Được tính là giao dịch với bên ngoài dù đánh dấu Với thành viên, vì vào ngày hóa đơn không phải là thành viên chính thức: {parties}. Trang Phân phối thu nhập liệt kê các hóa đơn này.',
    'nav.memberBusiness':
      'Giao dịch với thành viên',
    'mb.title':
      'Giao dịch với thành viên',
    'mb.preview':
      'Bản xem trước cho đến khi kế toán Việt Nam xem xét. Lấy từ các hóa đơn bán ra và mua vào đã ghi sổ, theo đánh dấu giao dịch, trước thuế, tính bằng {currency}.',
    'mb.ratio':
      '{percent} doanh thu là giao dịch với thành viên',
    'mb.noRevenue':
      'Kỳ này chưa có doanh thu, nên chưa có tỷ lệ giao dịch với thành viên.',
    'mb.ratioCosts':
      '{percent} chi phí là giao dịch với thành viên',
    'mb.noCosts':
      'Kỳ này chưa có chi phí, nên chưa có tỷ lệ giao dịch với thành viên.',
    'mb.min':
      'Mức tối thiểu theo điều lệ: {percent}.',
    'mb.noMin':
      'Điều lệ không quy định tỷ lệ tối thiểu.',
    'mb.below':
      'Thấp hơn tỷ lệ giao dịch với thành viên tối thiểu theo điều lệ ({min}). Đây là lưu ý, không phải từ chối: hãy báo kế toán của bạn.',
    'mb.col.side':
      'Hóa đơn',
    'mb.col.internal':
      'Với thành viên',
    'mb.col.external':
      'Với bên ngoài',
    'mb.col.unmarked':
      'Trong đó chưa đánh dấu',
    'mb.col.total':
      'Tổng cộng',
    'mb.revenue':
      'Bán ra (doanh thu)',
    'mb.costs':
      'Mua vào (chi phí)',
    'mb.unmarkedTitle':
      'Được tính là giao dịch với bên ngoài vì chưa được đánh dấu',
    'mb.unmarkedWhy':
      'Các hóa đơn lập trước khi có đánh dấu được tính là giao dịch với bên ngoài, theo quy định khi hai loại giao dịch không được tách riêng (Luật Hợp tác xã 2023, Điều 85).',
    'assets.indivisible':
      'Không chia',
    'assets.cameFrom':
      'Nguồn hình thành: {source}',
    'assets.book.title':
      'Tài sản không chia và quỹ không chia ngày {date} (bản xem trước)',
    'assets.book.cameFrom':
      'Nguồn hình thành',
    'assets.book.assets':
      'Tài sản',
    'assets.book.cost':
      'Nguyên giá',
    'assets.book.bookValue':
      'Giá trị còn lại',
    'assets.book.total':
      'Tất cả tài sản không chia',
    'assets.book.none':
      'Chưa có tài sản không chia. Hãy nhờ trợ lý đánh dấu tài sản là Không chia.',
    'assets.book.noSource':
      'Chưa ghi nguồn hình thành',
    'assets.book.noSourceHelp':
      'Hãy nhờ trợ lý ghi nguồn hình thành cho từng tài sản.',
    'assets.book.funds':
      'Quỹ không chia',
    'assets.book.fund':
      'Quỹ',
    'assets.book.balance':
      'Số dư',
    'assets.book.noFunds':
      'Điều lệ chưa có quỹ nào được đánh dấu không chia.',
    'assets.book.footer':
      'Không chia cho thành viên trong quá trình hợp tác xã hoạt động (Luật Hợp tác xã 2023, Điều 87).',
    'coop.source.stateLand':
      'Đất được Nhà nước giao không thu tiền sử dụng đất',
    'coop.source.indivisibleFund':
      'Quỹ đầu tư phát triển không chia',
    'coop.source.stateSupport':
      'Hỗ trợ của Nhà nước',
    'coop.source.gift':
      'Được tặng, cho',
    'coop.source.communityWorks':
      'Công trình được bàn giao',
    'coop.source.charter':
      'Do điều lệ quy định',
    'coop.preview':
      'Pacioli ghi sổ thành viên, vốn góp của thành viên, giao dịch với thành viên, tài sản không chia và phân phối thu nhập hằng năm của hợp tác xã. Các báo cáo riêng theo Thông tư 71/2024 sẽ có sau. Cho đến khi một kế toán Việt Nam xem xét, mọi số liệu chỉ là bản xem trước.',
    'coop.charter.title':
      'Quy định của Điều lệ',
    'coop.charter.what':
      'Mỗi thay đổi có hiệu lực từ ngày ghi và được lưu cùng người quyết định.',
    'coop.charter.none':
      'Chưa ghi Điều lệ. Hãy ghi quy định của Điều lệ để Pacioli kiểm tra các quỹ và việc phân phối thu nhập.',
    'coop.charter.inForce':
      'Hiệu lực từ {date}: {kind}',
    'coop.kind.cooperative':
      'Hợp tác xã',
    'coop.kind.union':
      'Liên hiệp hợp tác xã',
    'coop.charter.kind':
      'Loại hình',
    'coop.charter.funds':
      'Các quỹ',
    'coop.charter.fundName':
      'Tên quỹ',
    'coop.charter.fromMembers':
      'Tỷ lệ trích từ thu nhập với thành viên',
    'coop.charter.fromOthers':
      'Tỷ lệ trích từ thu nhập với người ngoài',
    'coop.charter.indivisible':
      'Không chia',
    'coop.charter.indivisibleHelp':
      'Không chia cho thành viên',
    'coop.charter.account':
      'Tài khoản',
    'coop.charter.yes':
      'Có',
    'coop.charter.no':
      'Không',
    'coop.charter.noFunds':
      'Chưa có quỹ nào.',
    'coop.charter.useShare':
      'Phần chia theo mức độ sử dụng',
    'coop.charter.useShareHelp':
      'Phần thu nhập với thành viên còn lại sau khi trích quỹ, được chia theo mức độ sử dụng sản phẩm, dịch vụ của từng thành viên. Ít nhất 51%; phần còn lại chia theo vốn góp.',
    'coop.charter.externalBasis':
      'Thu nhập với người ngoài được chia',
    'coop.charter.basis.capital':
      'theo vốn góp',
    'coop.charter.basis.use':
      'theo mức độ sử dụng',
    'coop.charter.useMeasure':
      'Mức độ sử dụng tính theo',
    'coop.charter.measure.sales':
      'Doanh số bán cho thành viên',
    'coop.charter.measure.purchases':
      'Doanh số mua từ thành viên',
    'coop.charter.minInternal':
      'Tỷ lệ giá trị giao dịch nội bộ tối thiểu',
    'coop.charter.minInternalHelp':
      'Tỷ lệ tối thiểu giá trị giao dịch với thành viên trong năm theo Điều lệ. Để trống nếu không có.',
    'coop.charter.minNone':
      'Không quy định',
    'coop.charter.decidedBy':
      'Người quyết định: {who}',
    'coop.charter.changes':
      'Các thay đổi',
    'coop.charter.changeFrom':
      'Từ {date}',
    'coop.charter.record':
      'Ghi quy định của Điều lệ',
    'coop.charter.recordChange':
      'Ghi thay đổi quy định',
    'coop.charter.from':
      'Hiệu lực từ',
    'coop.charter.fromHelp':
      'Toàn bộ quy định áp dụng từ ngày này. Mỗi ngày chỉ một thay đổi.',
    'coop.charter.addFund':
      'Thêm quỹ',
    'coop.charter.removeFund':
      'Bỏ',
    'coop.charter.removeFundOne':
      'Bỏ quỹ {name}',
    'coop.charter.fundMissing':
      'Hãy nhập tên quỹ.',
    'coop.charter.fundTwice':
      'Quỹ {name} bị ghi hai lần: mỗi quỹ chỉ ghi một lần.',
    'coop.charter.percentBad':
      'Một tỷ lệ phần trăm từ 0 đến 100, tối đa hai chữ số thập phân (ví dụ 5 hoặc 12,5).',
    'coop.charter.dateMissing':
      'Hãy chọn ngày quy định có hiệu lực.',
    'coop.charter.save':
      'Lưu quy định',
    'coop.charter.saved':
      'Đã ghi quy định của Điều lệ từ {date} (thao tác {id}).',
    'coop.charter.withdraw':
      'Rút lại thay đổi này',
    'coop.charter.withdrawWhat':
      'Quy định của thay đổi trước đó sẽ áp dụng lại. Thay đổi này vẫn nằm trong lịch sử, được đánh dấu đã rút lại.',
    'coop.charter.withdrawn':
      'Đã rút lại thay đổi từ {date} (thao tác {id}).',
    'coop.withdrawSend':
      'Rút lại',
    'coop.keep':
      'Giữ lại',
    'coop.members.title':
      'Thành viên',
    'coop.members.what':
      'Kết nạp thành viên là quyết định của hợp tác xã: chỉ bạn ghi việc này tại đây, cùng người quyết định và lý do. Vốn góp lấy từ các bút toán đã ghi sổ trên tài khoản vốn góp của thành viên.',
    'coop.members.none':
      'Chưa có thành viên nào. Khi kết nạp thành viên đầu tiên, tài khoản vốn góp của thành viên sẽ được tạo.',
    'coop.members.member':
      'Thành viên',
    'coop.members.kind':
      'Loại',
    'coop.members.since':
      'Từ ngày',
    'coop.members.capital':
      'Vốn góp',
    'coop.members.share':
      'Tỷ lệ',
    'coop.members.actions':
      'Thao tác',
    'coop.members.total':
      'Tổng vốn đã góp ngày {date}: {amount}',
    'coop.members.left':
      'Thành viên đã ra khỏi hợp tác xã',
    'coop.members.leftLine':
      '{party}: đã ra khỏi hợp tác xã ngày {date}',
    'coop.members.leftHolds':
      '{party}: đã ra khỏi hợp tác xã ngày {date}, còn giữ {amount} vốn góp',
    'coop.memberKind.official':
      'Thành viên chính thức',
    'coop.memberKind.associateCapital':
      'Thành viên liên kết góp vốn',
    'coop.memberKind.associate':
      'Thành viên liên kết không góp vốn',
    'coop.members.changes':
      'Các thay đổi',
    'coop.members.change.kind':
      '{party}: {kind} từ {date}',
    'coop.members.change.left':
      '{party}: ra khỏi hợp tác xã ngày {date}',
    'coop.members.decidedBy':
      'người quyết định: {who}',
    'coop.members.admit':
      'Kết nạp thành viên',
    'coop.members.changeKind':
      'Đổi loại thành viên',
    'coop.members.changeKindOf':
      'Đổi loại thành viên của {party}',
    'coop.members.leave':
      'Ghi nhận ra khỏi hợp tác xã',
    'coop.members.leaveOf':
      'Ghi nhận {party} ra khỏi hợp tác xã',
    'coop.members.partyMissing':
      'Hãy nhập tên thành viên, là một đối tác trong sổ sách.',
    'coop.members.lastDay':
      'Ngày cuối cùng là thành viên',
    'coop.members.lastDayHelp':
      'Vốn góp được tất toán vào ngày đó; từ ngày hôm sau họ không còn là thành viên.',
    'coop.members.dateMissing':
      'Hãy chọn ngày.',
    'coop.members.afterLatest':
      'Hãy chọn ngày sau {date}, ngày của thay đổi gần nhất của {party}. Để sửa thay đổi đó, hãy rút lại trước.',
    'coop.members.save':
      'Lưu',
    'coop.members.saved.admit':
      'Đã kết nạp {party} từ {date}: {kind} (thao tác {id}).',
    'coop.members.saved.change':
      '{party} từ {date}: {kind} (thao tác {id}).',
    'coop.members.saved.leave':
      'Đã ghi nhận {party} ra khỏi hợp tác xã ngày {date} (thao tác {id}).',
    'coop.members.withdraw':
      'Rút lại',
    'coop.members.withdrawWhat':
      'Thay đổi trước đó của thành viên sẽ áp dụng lại. Thay đổi này vẫn nằm trong lịch sử, được đánh dấu đã rút lại.',
    'coop.members.withdrawn':
      'Đã rút lại thay đổi của {party} từ {date} (thao tác {id}).',
    'coop.members.account':
      'Vốn góp của thành viên ghi trên tài khoản {account}.',
    'setup.coopNote':
      'Bản xem trước. Pacioli ghi sổ hợp tác xã trên hệ thống tài khoản của Thông tư 133, theo các quy định của Luật Hợp tác xã 2023 đã đọc đến nay: điều lệ, thành viên và vốn góp, giao dịch với thành viên, và tài sản không chia. Hệ thống tài khoản và báo cáo riêng theo Thông tư 71/2024 chưa có trong Pacioli. Sau khi thiết lập, hãy ghi Điều lệ trong Cài đặt và kết nạp thành viên ở Danh mục, Thành viên.',
    // task k113 (Product/UX PRODUCTUX-1): members page, one card.
    'coop.card.title':
      'Hợp tác xã (bản xem trước)',
    'coop.card.members':
      'Thành viên: {count} · vốn đã góp: {amount}',
    'coop.card.noMembers':
      'Chưa có thành viên: kết nạp thành viên ở trang Thành viên.',
    'nav.coopMembers':
      'Thành viên',
    'coop.members.viewerWhat':
      'Danh sách thành viên do chủ sở hữu ghi nhận. Vốn góp lấy từ các bút toán đã ghi sổ trên tài khoản vốn góp của thành viên.',
    'coop.members.filter':
      'Tìm thành viên',
    'coop.members.noMatch':
      'Không có thành viên nào có tên chứa “{text}”.',
    'coop.members.totalOn':
      'Vốn đã góp đến ngày {date}',
    'coop.members.showAll':
      'Hiện tất cả thay đổi ({count})',
    'coop.members.showLatest':
      'Chỉ hiện {count} thay đổi gần nhất',
    'coop.members.charterLink':
      'Điều lệ trong Cài đặt',
    'coop.check.status.above':
      'Vượt mức',
    'coop.check.status.within':
      'Trong giới hạn',
    'coop.check.withinFold':
      'Trong giới hạn: {count}',
    'mb.unmarkedShowAll':
      'Hiện tất cả ({count})',
    'mb.unmarkedAct':
      'Hóa đơn đã ghi sổ không thể gắn dấu, nên các hóa đơn này vẫn được tính là giao dịch với bên ngoài. Nếu hóa đơn nào thực ra là với thành viên, hãy nhờ agent điều chỉnh bằng hóa đơn điều chỉnh giảm và một hóa đơn mới, hóa đơn mới sẽ được gắn dấu.',
    'nav.incomeDistribution':
      'Phân phối thu nhập',
    'dist.title':
      'Phân phối thu nhập',
    'dist.preview':
      'Bản xem trước cho đến khi kế toán Việt Nam xem xét.',
    'dist.check.title':
      'Hãy để kế toán của bạn kiểm tra cách tách thu nhập này trước',
    'dist.check.fact':
      'Pacioli tách thu nhập trong năm theo mục đích của từng khoản. Chỉ chi phí liên quan trực tiếp đến giao dịch với thành viên mới được trừ vào thu nhập từ thành viên (Nghị định 113/2024, Điều 20; từ ngày 01/02/2027 là Nghị định 440/2026, Điều 24). Kế toán của bạn vẫn phải kiểm tra cách tách này trước khi chi trả cho thành viên hoặc nộp số liệu cho cơ quan thuế. Quy định còn để ngỏ các điểm sau, và câu trả lời có thể làm thay đổi số tiền trích vào các quỹ và phần của từng thành viên:',
    'dist.check.point.management':
      'Chi phí quản lý: khi phân phối thu nhập, có được chia cả cho phần từ thành viên và phần từ bên ngoài không, và theo tiêu thức nào? Pacioli dùng tiêu thức bạn đã nêu.',
    'dist.check.point.produce':
      'Sản phẩm hợp tác xã mua của thành viên rồi bán lại: thu nhập đó là từ thành viên hay từ bên ngoài? Pacioli tính là từ bên ngoài, trừ khi bạn đã đánh dấu là với thành viên.',
    'dist.check.point.loss':
      'Lỗ từ giao dịch với thành viên hoặc với bên ngoài: có được trừ vào thu nhập của phần còn lại không? Pacioli trừ vào phần đó, để tổng số phân phối không vượt quá thu nhập trong năm.',
    'dist.check.point.tax':
      'Thuế thu nhập doanh nghiệp: bao nhiêu thuộc phần từ thành viên, phần từ bên ngoài và phần của quỹ chung không chia? Pacioli dùng số tiền bạn đã nêu.',
    'dist.check.point.exempt':
      'Phần thu nhập hình thành quỹ chung không chia được miễn thuế thu nhập doanh nghiệp (Nghị định 320/2025, Điều 4). Năm nay được miễn bao nhiêu? Pacioli không tính số này, nên hãy hỏi kế toán xem số thuế trong sổ đã tính đến khoản miễn chưa.',
    'dist.check.factNotSeparable':
      'Bạn đã xác nhận thu nhập năm nay không phân tách được, nên toàn bộ thu nhập, trừ phần của riêng quỹ chung không chia, được tính là từ bên ngoài (Luật 17/2023, Điều 85). Kế toán của bạn vẫn phải kiểm tra điều này trước khi chi trả cho thành viên hoặc nộp số liệu cho cơ quan thuế. Quy định còn để ngỏ các điểm sau:',
    'dist.check.postedOldSplit':
      '{entry} được tách theo cách cũ của Pacioli nên số tiền khác với số liệu ở đây; bút toán vẫn giữ nguyên, Pacioli không đề xuất bút toán điều chỉnh, và kế toán của bạn quyết định cách xử lý, nhất là khi đã chi trả cho thành viên hoặc đã nộp số liệu cho cơ quan thuế.',
    'dist.check.page':
      'Đừng duyệt việc phân phối và đừng nộp số liệu tách này cho cơ quan thuế trước khi kế toán của bạn kiểm tra.',
    'dist.check.approval':
      'Đừng duyệt yêu cầu này và đừng nộp số liệu tách này cho cơ quan thuế trước khi kế toán của bạn kiểm tra. Nếu cách tách sai, hãy từ chối yêu cầu này, sửa lại phần, tiêu thức hoặc số thuế trên trang Phân phối thu nhập, rồi bảo trợ lý lập lại. Nếu Pacioli vẫn không tách được như kế toán của bạn, hãy bảo trợ lý lập một bút toán thông thường theo số tiền kế toán đưa ra. Số tiền ghi sổ phải là số đã được Đại hội thành viên thông qua.',
    'dist.check.batch':
      'Đừng duyệt lô này và đừng nộp số liệu tách này cho cơ quan thuế trước khi kế toán của bạn kiểm tra {entry}. Nếu cách tách sai, hãy từ chối cả lô và bảo trợ lý gửi lại yêu cầu duyệt cho các chứng từ còn lại, không kèm bút toán này. Sửa lại phần, tiêu thức hoặc số thuế trên trang Phân phối thu nhập, rồi bảo trợ lý lập lại bút toán phân phối. Nếu Pacioli vẫn không tách được như kế toán của bạn, hãy bảo trợ lý lập một bút toán thông thường theo số tiền kế toán đưa ra. Số tiền ghi sổ phải là số đã được Đại hội thành viên thông qua.',
    'dist.check.approved':
      'Bút toán đã được duyệt nhưng chưa ghi sổ. Hãy bảo trợ lý khoan ghi sổ bút toán này, dù ghi riêng hay ghi theo lô, và đừng nộp số liệu tách này cho cơ quan thuế, trước khi kế toán của bạn kiểm tra. Nếu cách tách sai, hãy sửa lại phần, tiêu thức hoặc số thuế trên trang Phân phối thu nhập. Khi số tiền đã thay đổi, Pacioli từ chối ghi sổ bút toán này, sau đó trợ lý có thể hủy và lập lại. Nếu Pacioli vẫn không tách được như kế toán của bạn, đừng ghi sổ bút toán này và hãy bảo trợ lý lập một bút toán thông thường theo số tiền kế toán đưa ra. Số tiền ghi sổ phải là số đã được Đại hội thành viên thông qua.',
    'dist.check.posted':
      '{entry} đã được ghi sổ. Hãy để kế toán của bạn kiểm tra cách tách trước khi chi trả cho thành viên theo bút toán này hoặc nộp số liệu tách cho cơ quan thuế.',
    'dist.check.own':
      'Nếu số tiền do kế toán của bạn đưa ra đã được ghi sổ bằng một bút toán thông thường thì năm này đã xong. Hãy cho biết đó là bút toán nào, để Pacioli không lập hay ghi sổ thêm bút toán khác và ghi Có cho thành viên hai lần.',
    'dist.check.done':
      'Nếu số tiền kế toán của bạn đưa ra cho năm {year} đã được ghi sổ bằng một bút toán thông thường thì năm đó đã xong. Đừng duyệt và đừng ghi sổ bút toán này: thành viên sẽ được ghi có hai lần. Hãy chỉ ra bút toán đó trên trang Phân phối thu nhập, Pacioli sẽ từ chối bút toán này.',
    'dist.year':
      'Năm tài chính',
    'dist.yearOption':
      '{year} ({from} – {to})',
    'dist.inProgress':
      'Năm {year} chưa kết thúc, nên các số liệu này còn có thể thay đổi.',
    'dist.entries':
      'Bút toán phân phối của năm',
    'dist.entry.none':
      'Chưa lập nháp. Trợ lý lập một bút toán nhật ký, và bút toán chỉ được ghi sổ sau khi được duyệt.',
    'dist.entry.current':
      'Bản nháp {entry}, ngày {date}, khớp với các số liệu dưới đây.',
    'dist.entry.posted':
      'Đã ghi sổ: {entry}, ngày {date}.',
    'dist.entry.postedMoved':
      'Đã ghi sổ: {entry}, ngày {date}. Sổ sách đã thay đổi từ đó: {fact}. Bút toán đã ghi sổ vẫn giữ nguyên.',
    'dist.entry.stale':
      'Bản nháp {entry}, ngày {date}, không còn khớp với sổ sách: {fact}. Nếu ghi sổ sẽ bị từ chối.',
    'dist.entry.stalePosted':
      'Bản nháp {entry} không thể ghi sổ: phân phối năm {year} đã được ghi sổ ({entries}).',
    'dist.entry.staleRefused':
      'Bản nháp {entry} không thể ghi sổ: {reason}',
    'dist.entry.approval':
      'Yêu cầu duyệt {id}',
    'dist.entry.noApproval':
      'Chưa gửi yêu cầu duyệt.',
    'dist.wayOut.RejectAgain':
      'Hãy từ chối yêu cầu duyệt; trợ lý sẽ lập lại bản nháp.',
    'dist.wayOut.RejectReplaced':
      'Hãy từ chối yêu cầu duyệt; bản ở trên thay thế nó.',
    'dist.wayOut.RejectOnly':
      'Hãy từ chối yêu cầu duyệt; trợ lý sẽ hủy bản nháp.',
    'dist.wayOut.DiscardAgain':
      'Trợ lý hủy bản nháp này và lập lại.',
    'dist.wayOut.DiscardReplaced':
      'Trợ lý hủy bản nháp này; bản ở trên thay thế nó.',
    'dist.wayOut.DiscardOnly':
      'Trợ lý hủy bản nháp này.',
    'dist.wayOut.ApprovedAgain':
      'Để gỡ bản nháp này, trợ lý thử ghi sổ, Pacioli từ chối, rồi trợ lý hủy bản nháp và lập lại.',
    'dist.wayOut.ApprovedReplaced':
      'Để gỡ bản nháp này, trợ lý thử ghi sổ, Pacioli từ chối, rồi trợ lý hủy bản nháp; bút toán ở trên thay thế nó.',
    'dist.wayOut.ApprovedOnly':
      'Để gỡ bản nháp này, trợ lý thử ghi sổ, Pacioli từ chối, rồi trợ lý hủy bản nháp.',
    'dist.fact.income':
      'thu nhập sau thuế của năm nay là {now}, không phải {was}',
    'dist.fact.share':
      'phần của {name} nay là {now}, không phải {was}',
    'dist.fact.rows':
      'bút toán có dòng không thuộc phân phối ({accounts})',
    'dist.refusal.loss':
      'Năm {year} lỗ {amount}, nên không có gì để phân phối. Khoản lỗ được chuyển sang năm sau (Luật Hợp tác xã 2023, Điều 89).',
    'dist.refusal.nothing':
      'Năm {year} không có thu nhập sau thuế, nên không có gì để phân phối.',
    'dist.refusal.noCharter':
      'Đến ngày {date}, ngày cuối của năm {year}, chưa ghi nhận điều lệ nào, nên chưa biết các quỹ và tỷ lệ phân phối.',
    'dist.refusal.noBasis':
      'Trong năm {year}, không thành viên nào sử dụng dịch vụ của hợp tác xã qua hóa đơn đánh dấu Với thành viên hoặc có vốn góp, nên không có ai để phân phối.',
    'dist.refusal.charterLink':
      'Ghi nhận quy định điều lệ trong Cài đặt',
    'dist.heading':
      'Thu nhập sau thuế năm {year}: {amount}',
    'dist.split':
      'Từ thành viên {members} · từ bên ngoài {others}',
    'dist.splitFund':
      'Từ thành viên {members} · từ bên ngoài {others} · của riêng quỹ chung không chia {fund}',
    'dist.basis':
      'Trước thuế thu nhập: thành viên {members}, bên ngoài {others}, quỹ chung không chia {fund}. Thuế thu nhập: {tax}. Đã trừ chi phí quản lý và chi phí chung khác {shared}.',
    'dist.refusal.notKnown':
      'Chưa thể tách thu nhập năm {year}: Pacioli chưa biết hết từng khoản là từ thành viên, từ bên ngoài hay của quỹ chung không chia. Chủ sổ xác định cùng kế toán.',
    // Issue 265 step 5: what the owner still has to say, and has said.
    'dist.q.title':
      'Chưa thể tách thu nhập năm {year}',
    'dist.q.count':
      'Còn phải trả lời: {count}. Hãy hỏi kế toán trước khi trả lời.',
    'dist.q.ownerOnly':
      'Chủ sổ trả lời các mục này.',
    'dist.q.record': 'Ghi nhận',
    'dist.q.choose': 'Chọn',
    'dist.q.missing':
      'Hãy điền mục này.',
    'dist.q.recorded': 'Đã ghi nhận.',
    'dist.q.done':
      'Không còn câu hỏi nào cản trở: thu nhập năm {year} đã được tách.',
    'dist.q.doneInterest':
      'Bên dưới còn một câu hỏi về tiền lãi. Hãy trả lời trước khi lập bản nháp phân phối.',
    'dist.q.lastReason':
      'Dùng lại lý do trước: “{reason}”',
    'dist.q.takenBack': 'Đã rút lại.',
    'dist.q.same':
      'Không có gì thay đổi: nội dung này đã được ghi nhận trước đó.',
    'dist.q.reaches.posted':
      'Nội dung này cũng ảnh hưởng đến năm {year}, năm đã ghi sổ bút toán phân phối ({entry}). Bút toán đó giữ nguyên. Hãy hỏi kế toán xem có cần điều chỉnh không, nhất là khi đã chi trả cho thành viên.',
    'dist.q.reaches.draft':
      'Nếu bản nháp {entry} của năm {year} không còn khớp, Pacioli sẽ từ chối ghi sổ, và trang này, ở năm {year}, cho biết cách xử lý.',
    'dist.q.closed.posted':
      'Bút toán phân phối năm {year} đã được ghi sổ ({entry}), nên không thể thay đổi các câu trả lời riêng của năm này. Bút toán giữ nguyên. Nếu có câu trả lời sai, hãy hỏi kế toán nên làm gì, nhất là khi đã chi trả cho thành viên.',
    'dist.q.closed.named':
      'Bạn đã xác định {entry} là bút toán phân phối năm {year}, nên không thể thay đổi các câu trả lời riêng của năm này. Nếu có câu trả lời sai, hãy hỏi kế toán nên làm gì. Chỉ rút lại việc xác định khi {entry} không phải là bút toán phân phối: nếu không, Pacioli có thể lập thêm một bút toán nữa và thành viên được ghi có hai lần.',
    'dist.q.moved':
      'Số liệu trong năm đã thay đổi kể từ khi bạn trả lời ngày {date}. Hãy kiểm tra câu trả lời và ghi nhận lại.',
    'dist.q.costsToo':
      'Nếu đây không phải là giao dịch với thành viên thì chi phí của nó cũng không phải (Nghị định 113/2024, Điều 20; từ ngày 01/02/2027 là Nghị định 440/2026, Điều 24). Hãy kiểm tra cả mục đích đã đánh dấu cho các chi phí đó.',
    'dist.q.block.agreements':
      'Thỏa thuận bằng văn bản với thành viên ({count})',
    'dist.q.block.lines':
      'Các khoản này thuộc hoạt động nào ({count})',
    'dist.q.block.management': 'Chi phí quản lý',
    'dist.q.block.tax': 'Thuế thu nhập doanh nghiệp',
    'dist.q.agreements.why':
      'Giao dịch với thành viên chỉ được tính là với thành viên khi có thỏa thuận bằng văn bản vào ngày giao dịch (Luật 17/2023, Điều 4). Pacioli chưa ghi nhận thỏa thuận nào với các thành viên này.',
    'dist.q.agreements.only':
      'Chỉ ghi nhận thỏa thuận bạn có bằng văn bản, với ngày ghi trong văn bản. Nếu văn bản được ký sau giao dịch mà nó cần áp dụng, hãy hỏi kế toán trước.',
    'dist.q.agreements.business':
      'Số chứng từ: {count} · {amount} · từ {first} đến {last}',
    'dist.q.agreements.by':
      'tính theo hóa đơn {name} ngày {date}',
    'dist.q.agreements.kind':
      'Có văn bản gì với {name}?',
    'dist.q.agreements.kindIn':
      'Có văn bản gì với {name} cho năm {year}?',
    'dist.q.agreements.written':
      'Có thỏa thuận bằng văn bản',
    'dist.q.agreements.none':
      'Không có văn bản nào trong năm {year}',
    'dist.q.agreements.noneWhat':
      'Khi đó, giao dịch của {name} trong năm {year} được tính là với bên ngoài và không tính vào mức độ sử dụng hợp tác xã của họ.',
    'dist.q.agreements.began':
      'Ngày thỏa thuận có hiệu lực',
    'dist.q.agreements.ended':
      'Ngày hết hiệu lực (để trống: còn hiệu lực)',
    'dist.q.agreements.order':
      'Ngày hết hiệu lực không thể trước ngày có hiệu lực.',
    'dist.q.lines.account':
      '{account} · số khoản: {count} · {amount}',
    'dist.q.lines.all':
      'Trả lời giống nhau cho tất cả',
    'dist.q.lines.what':
      '{name} thuộc hoạt động nào?',
    'dist.q.lines.returned':
      'Câu trả lời cho chứng từ gốc cũng áp dụng cho chứng từ trả lại {name}.',
    'dist.q.lines.none':
      'Pacioli không thể nhận một câu trả lời chung cho khoản này. Hãy hỏi kế toán nên ghi nhận thế nào và nhờ agent sửa lại.',
    'dist.q.lines.whole':
      'Câu trả lời này áp dụng cho toàn bộ {account} trong năm.',
    'dist.q.lines.as':
      'Bạn đang nêu tên ai?',
    'dist.q.lines.member': 'Thành viên',
    'dist.q.lines.household':
      'Thành viên có hộ gia đình được phục vụ',
    'dist.q.lines.shared':
      'Chia như chi phí quản lý',
    'dist.q.lines.missing':
      'Hãy trả lời ít nhất một khoản.',
    'dist.q.lines.record':
      'Ghi nhận các câu trả lời này ({count})',
    'dist.q.why.mark':
      'Chi phí này cần có mục đích: Pacioli không thể xác định từ tài khoản.',
    'dist.q.why.confirm':
      'Tài khoản này có thể chứa nhiều loại thu nhập hoặc chi phí. Hãy cho biết khoản này là gì.',
    'dist.q.why.nobody':
      'Thu nhập này được đánh dấu là cho thành viên nhưng chưa nêu tên thành viên nào. Hãy cho biết đó là của thành viên nào, hoặc chọn giao dịch với bên ngoài.',
    'dist.q.why.several':
      'Thu nhập này được đánh dấu là cho thành viên, nhưng bút toán có nhiều đối tượng và không phải tất cả đều được tính là thành viên có thỏa thuận. Hãy nhờ agent làm thủ tục hủy bút toán này rồi lập lại, mỗi đối tượng một bút toán, hoặc chọn giao dịch với bên ngoài.',
    'dist.q.why.sale':
      'Pacioli không tìm thấy hóa đơn cho số hàng này nên không biết ai đã mua.',
    'dist.q.why.loss':
      'Tài sản chung không chia được bán lỗ. Các quy định mà Pacioli biết chỉ đưa phần lãi vào quỹ chung không chia và không nói ai chịu phần lỗ. Hãy hỏi kế toán.',
    'dist.q.why.lines':
      'Pacioli không khớp được khoản này với các dòng của chứng từ.',
    'dist.q.why.interest':
      'Bạn đã cho biết một phần tiền lãi trong năm là của quỹ chung không chia. Hãy cho biết là khoản nào.',
    'dist.q.share.open':
      'Chia tài khoản này như chi phí quản lý',
    'dist.q.share.what':
      'Thông tư chỉ nêu tài khoản 642. Chỉ chia {account} theo cùng cách đó nếu kế toán của bạn đồng ý. Việc này áp dụng cho toàn bộ tài khoản trong năm, trừ các dòng bạn đã xác định mục đích.',
    'dist.q.management.why':
      'Chi phí quản lý (tài khoản 642, gồm cả chi phí bán hàng): quy định không nói chia theo tiêu thức nào, hoặc có được chia khi phân phối thu nhập hay không. Thành viên chịu phần nào? Hãy hỏi kế toán.',
    'dist.q.management.part':
      'Phần của thành viên',
    'dist.q.management.whole':
      'Trên tổng số',
    'dist.q.management.revenue':
      'Doanh thu trong năm theo sổ: {amount}.',
    'dist.q.management.shares':
      'Thành viên chịu {members}, bên ngoài chịu {others}.',
    'dist.q.management.bad':
      'Hãy nhập hai số nguyên, số thứ nhất không lớn hơn số thứ hai.',
    'dist.q.management.words':
      'Tiêu thức chia theo cách nói của bạn, ví dụ “theo doanh thu”',
    'dist.q.tax.why':
      'Trong số thuế thu nhập doanh nghiệp của năm, bao nhiêu thuộc thu nhập từ thành viên, từ bên ngoài và của quỹ chung không chia? Pacioli không tính số này. Nhập 0 nếu không có.',
    'dist.q.tax.members': 'Thu nhập từ thành viên',
    'dist.q.tax.others': 'Thu nhập từ bên ngoài',
    'dist.q.tax.fund': 'Của quỹ chung không chia',
    'dist.q.tax.bad': 'Hãy nhập số tiền.',
    'dist.q.tax.sum':
      'Tổng ba phần là {sum}, không phải {tax}.',
    'dist.q.tax.fits':
      'Tổng ba phần là {tax}, bằng thuế thu nhập doanh nghiệp của năm.',
    'dist.q.notSeparable.open':
      'Không tách riêng được năm này?',
    'dist.q.notSeparable.what':
      'Nếu sổ sách không tách được thu nhập từ thành viên và từ bên ngoài, toàn bộ được tính là thu nhập từ bên ngoài, trừ phần của chính quỹ chung không chia (Luật 17/2023, Điều 85). Thu nhập từ thành viên bằng 0, và thành viên được chi trả từ phần bên ngoài theo điều lệ. Cơ quan thuế và Nhà nước dựa vào việc tách riêng này để xét ưu đãi thuế và hỗ trợ, nên hãy hỏi kế toán xem bạn có thể mất gì. Bạn vẫn phải trả lời về thuế thu nhập doanh nghiệp, về những khoản có thể là của quỹ chung không chia và, nếu điều lệ chi trả theo mức độ sử dụng, về thỏa thuận bằng văn bản với thành viên.',
    'dist.q.notSeparable.record':
      'Không tách riêng được',
    'dist.q.interest.ask':
      'Trong tiền lãi của năm ({amount}), có phần nào từ tiền gửi của quỹ chung không chia không?',
    'dist.q.interest.what':
      'Câu hỏi này không cản trở việc tách thu nhập. Cho đến khi bạn trả lời, không phần nào được tính là của quỹ chung không chia. Hãy trả lời trước khi lập bản nháp phân phối: sau đó trang này không hỏi nữa.',
    'dist.q.interest.yes':
      'Có. Sau đó Pacioli sẽ hỏi là những dòng nào.',
    'dist.q.interest.no': 'Không',
    'dist.a.title':
      'Các câu trả lời của bạn ({count})',
    'dist.a.whoWhen':
      '{by}, lúc {at}: {reason}',
    'dist.a.who': 'Người ghi nhận {by}: {reason}',
    'dist.a.takeBack': 'Rút lại',
    'dist.a.takeBackOf':
      'Rút lại: {answer}',
    'dist.a.takeBackPosted':
      'Bút toán phân phối năm {year} đã được ghi sổ, nên trang này sẽ không hỏi lại câu này.',
    'dist.a.nothing':
      'Không có văn bản nào với {name} trong năm {year}',
    'dist.a.agreement':
      'Thỏa thuận bằng văn bản với {name} từ ngày {began}, còn hiệu lực',
    'dist.a.agreementTo':
      'Thỏa thuận bằng văn bản với {name} từ ngày {began} đến ngày {ended}',
    'dist.a.mark':
      '{document}, tài khoản {account}, {amount}: {purpose}',
    'dist.a.markMember':
      '{document}, tài khoản {account}, {amount}: {purpose} (thành viên: {name})',
    'dist.a.markHousehold':
      '{document}, tài khoản {account}, {amount}: {purpose} (hộ gia đình của {name})',
    'dist.a.unreadable':
      'Pacioli không đọc được câu trả lời này cho năm {year}, nên không tính đến.',
    'dist.a.tax':
      'Thuế thu nhập doanh nghiệp: thành viên {members}, bên ngoài {others}, quỹ chung không chia {fund}',
    'dist.a.management':
      'Chi phí quản lý: thành viên chịu {a} trên {b} ({words})',
    'dist.a.list':
      'Tài khoản được xếp vào một bên: {accounts}',
    'dist.a.notSeparable':
      'Không tách riêng được thu nhập năm {year}',
    'dist.a.interestYes':
      'Một phần tiền lãi trong năm là của quỹ chung không chia',
    'dist.a.interestNo':
      'Không có phần tiền lãi nào trong năm là của quỹ chung không chia',
    'dist.monthEnd.needs':
      'Phân phối thu nhập năm {year} còn câu hỏi cần trả lời: {count}. Việc này không ngăn việc khóa sổ.',
    'dist.monthEnd.link': 'Trả lời',
    'coop.members.agreement':
      'Thỏa thuận bằng văn bản: {agreements}',
    'dist.refusal.splitCorrected':
      'Cách Pacioli tách thu nhập giữa thành viên, bên ngoài và quỹ chung không chia đã được sửa, và chưa thể tách thu nhập năm {year}: chưa phải khoản nào cũng đã xác định được bên.',
    'dist.refusal.noFund':
      'Năm {year} có thu nhập của quỹ chung không chia, nhưng điều lệ chưa ghi quỹ chung không chia nào để nhận.',
    'dist.funds':
      'Các quỹ',
    'dist.col.fund':
      'Quỹ',
    'dist.col.ownIncome':
      'Thu nhập của riêng quỹ',
    'dist.col.fromMembers':
      'Từ thành viên',
    'dist.col.fromOthers':
      'Từ bên ngoài',
    'dist.col.amount':
      'Số tiền',
    'dist.indivisible':
      'Không chia',
    'dist.fundsTotal':
      'Tổng các quỹ',
    'dist.leftMembers':
      'Thu nhập từ thành viên còn lại sau các quỹ: {total} trừ {funds} còn {left}.',
    'dist.membersSplit':
      '{useShare} được chia theo mức sử dụng dịch vụ ({byUse}) và {capShare} theo vốn góp ({byCapital}). Công sức đóng góp chưa được tính.',
    'dist.leftOthers':
      'Thu nhập từ bên ngoài còn lại sau các quỹ: {total} trừ {funds} còn {left}.',
    'dist.othersByUse':
      'Phần này chia theo mức sử dụng dịch vụ, theo điều lệ.',
    'dist.othersByCapital':
      'Phần này chia theo vốn góp, theo điều lệ.',
    'dist.fb.MEMBERS_NO_INCOME':
      'Giao dịch với thành viên bị lỗ trong năm, nên không phân phối khoản nào là thu nhập từ thành viên, và thu nhập từ bên ngoài gánh khoản lỗ đó.',
    'dist.fb.OTHERS_NO_INCOME':
      'Giao dịch với bên ngoài bị lỗ trong năm, nên không phân phối khoản nào là thu nhập từ bên ngoài, và thu nhập từ thành viên gánh khoản lỗ đó. Quỹ chung không chia chỉ gánh phần mà thu nhập từ thành viên không đủ.',
    'dist.fact.split':
      'cách Pacioli tách thu nhập giữa thành viên, bên ngoài và quỹ chung không chia đã được sửa',
    'dist.fact.membership':
      'giao dịch với {parties} nay được tính là giao dịch với bên ngoài, vì vào ngày hóa đơn họ không phải là thành viên chính thức',
    'dist.entry.staleSplit':
      'Bản nháp {entry}, ngày {date}, không còn khớp với cách tách thu nhập giữa thành viên và bên ngoài: {fact}. Nếu ghi sổ sẽ bị từ chối.',
    'dist.entry.postedSplit':
      'Đã ghi sổ: {entry}, ngày {date}. Cách tách thu nhập giữa thành viên và bên ngoài đã thay đổi từ đó: {fact}. Bút toán đã ghi sổ vẫn giữ nguyên.',
    'dist.differs.title':
      'Chỗ bút toán đã ghi sổ khác với số liệu hiện nay',
    'dist.differs.who':
      'Quỹ hoặc thành viên',
    'dist.differs.was':
      'Đã ghi sổ',
    'dist.differs.now':
      'Hiện nay',
    'dist.entry.postedNotKnown':
      'Đã ghi sổ: {entry}, ngày {date}. Pacioli chưa thể cho biết bút toán này có khớp với cách tách thu nhập giữa thành viên, bên ngoài và quỹ chung không chia hay không, vì năm {year} còn khoản chưa xác định. Bút toán đã ghi sổ vẫn giữ nguyên.',
    'dist.approval.staleSplit':
      'Bản phân phối thu nhập này không còn khớp với cách tách thu nhập giữa thành viên và bên ngoài: {fact}. Nếu ghi sổ sẽ bị từ chối, nên không thể phê duyệt.',
    'dist.approval.staleSplitApproved':
      'Bản phân phối thu nhập này không còn khớp với cách tách thu nhập giữa thành viên và bên ngoài: {fact}.',
    'dist.notCounted.party':
      '{party}: {invoices}. Trong sổ thành viên: {membership}.',
    'dist.notCounted.invoice':
      '{name} ngày {date}, {amount}',
    'dist.notCounted.rest':
      '{count} hóa đơn khác, {amount}',
    'dist.notCounted.since':
      '{kind} từ {date}',
    'dist.notCounted.left':
      'ngày cuối là thành viên {date}',
    'dist.notCounted.never':
      'chưa được ghi là thành viên',
    'dist.notCounted.fix':
      'Nếu sổ thành viên sai, ví dụ ngày gia nhập ghi quá muộn, hãy sửa tại đó.',
    'dist.notCounted.link':
      'Mở sổ thành viên',
    'dist.named.who':
      '{by} đã ghi nhận: {reason}',
    'dist.named.none':
      'Bạn có thể chỉ ra bút toán đó tại đây khi bút toán đã ghi sổ, có ngày sau ngày kết thúc năm và ghi Nợ tài khoản 421. Nếu bút toán có ngày trong năm, hãy hỏi kế toán xem đó có phải chỉ là tạm trích hay không.',
    'dist.named.name':
      'Chỉ ra bút toán của năm',
    'dist.named.entry':
      'Bút toán nào là bút toán phân phối của năm?',
    'dist.named.choose':
      'Chọn một bút toán',
    'dist.named.option':
      '{entry} · {date} · {amount} · ghi Có {to}',
    'dist.named.optionLate':
      '{entry} · {date} · {amount} · ghi Có {to} · hơn một năm sau ngày kết thúc năm',
    'dist.named.several':
      'Nếu phân phối được ghi sổ bằng nhiều bút toán, hãy chọn bút toán ghi Có cho thành viên.',
    'dist.named.entryMissing':
      'Hãy chọn bút toán.',
    'dist.named.save':
      'Đây là bút toán phân phối',
    'dist.named.saved':
      'Đã ghi nhận: {entry} là bút toán phân phối của năm {year}. Pacioli sẽ không lập hay ghi sổ bút toán phân phối nào khác cho năm đó.',
    'dist.named.withdraw':
      'Rút lại',
    'dist.named.withdrawWhat':
      'Bút toán vẫn được giữ trên sổ, nhưng không còn được tính là bút toán phân phối của năm {year}, nên Pacioli có thể lập lại.',
    'dist.named.withdrawn':
      'Đã rút lại: {entry} không còn được tính là bút toán phân phối của năm {year}. Bút toán vẫn được giữ trên sổ.',
    'dist.check.named':
      '{entry} là bút toán phân phối của năm, theo số tiền kế toán của bạn đưa ra. Các số bên dưới là do Pacioli tính và có thể khác. Đừng chi trả cho thành viên hay nộp cho cơ quan thuế theo các số này.',
    'dist.entry.named':
      '{entry}, ngày {date}, là bút toán phân phối của năm. Đây là bút toán thông thường, không phải bản nháp của Pacioli.',
    'coop.refusal.DISTRIBUTION_ENTRY_UNFIT':
      '{entry} không thể là bút toán phân phối của năm. Đó phải là bút toán đã ghi sổ, có ngày sau {date}, ghi Nợ tài khoản 421 và không phải là bút toán kết chuyển.',
    'coop.refusal.DISTRIBUTION_ENTRY_OTHER_YEAR':
      '{entry} đã được ghi nhận là bút toán phân phối của năm {year}. Hãy rút lại trước.',
    'coop.refusal.DISTRIBUTION_POSTED':
      'Bút toán phân phối của năm đã được ghi sổ ({entries}).',
    'dist.fb.OUTSIDE_AGREEMENT':
      'Có giao dịch đánh dấu Với thành viên, tổng cộng {amount} chưa thuế, nhưng thỏa thuận bằng văn bản của thành viên không có hiệu lực vào ngày giao dịch. Các giao dịch này được tính là với bên ngoài (Điều 4).',
    'dist.notInUse':
      'Thu nhập này được tính là từ thành viên nhưng không tính vào mức độ sử dụng của họ: Pacioli tính mức độ sử dụng từ hóa đơn. Hãy hỏi kế toán xem điều lệ của bạn có tính khoản này không.',
    'dist.outsideAgreement.party':
      '{party}: {invoices}. Thỏa thuận bằng văn bản: {agreements}.',
    'dist.outsideAgreement.from':
      'từ ngày {began}',
    'dist.outsideAgreement.fromTo':
      'từ ngày {began} đến ngày {ended}',
    'dist.outsideAgreement.nothing':
      'không có văn bản nào trong năm {year}',
    'dist.fb.NOT_MEMBER_THAT_DAY':
      'Có giao dịch đánh dấu Với thành viên, tổng cộng {amount} chưa thuế, nhưng vào ngày giao dịch khách hàng, nhà cung cấp hoặc thành viên được nêu tên không phải là thành viên chính thức. Các giao dịch này được tính là với bên ngoài (Điều 4).',
    'dist.fb.NO_MEMBER_SALES':
      'Năm nay không có doanh thu nào đánh dấu Với thành viên, nên toàn bộ thu nhập được tính là từ bên ngoài (Điều 85).',
    'dist.fb.NO_USE':
      'Năm nay không ghi nhận mức sử dụng dịch vụ của thành viên nào, nên toàn bộ được chia theo vốn góp ({byCapital}).',
    'dist.fb.NO_CAPITAL':
      'Năm nay không thành viên nào có vốn góp, nên toàn bộ được chia theo mức sử dụng dịch vụ ({byUse}).',
    'dist.fb.OTHERS_BY_USE':
      'Điều lệ chia phần này theo vốn góp, nhưng năm nay không thành viên nào có vốn góp, nên được chia theo mức sử dụng dịch vụ.',
    'dist.fb.OTHERS_BY_CAPITAL':
      'Điều lệ chia phần này theo mức sử dụng dịch vụ, nhưng năm nay không ghi nhận mức sử dụng của thành viên nào, nên được chia theo vốn góp.',
    'dist.fb.UNNAMED_CAPITAL':
      'Tài khoản vốn góp của thành viên có {amount} trên các dòng không ghi tên thành viên; số này không được tính vào ngày-vốn của ai.',
    'dist.members':
      'Phần của các thành viên',
    'dist.col.member':
      'Thành viên',
    'dist.col.byUse':
      'Theo sử dụng',
    'dist.col.byCapital':
      'Theo vốn góp',
    'dist.col.total':
      'Tổng',
    'dist.useBasis':
      'sử dụng {use} · {percent}',
    'dist.capBasis':
      '{percent} ngày-vốn',
    'dist.capitalDays':
      'Ngày-vốn là vốn góp nắm giữ × số ngày nắm giữ.',
    'dist.rowsTotal':
      'Các thành viên đang hiện',
    'dist.allMembers':
      'Tất cả thành viên',
    'dist.byCapitalParts':
      '{members} từ thu nhập từ thành viên, {others} từ bên ngoài',
    'dist.footer':
      'Các quỹ {funds} và các thành viên {members} cộng lại là {total}, thu nhập sau thuế của năm.',
    'dist.showAll':
      'Hiện tất cả {count} thành viên',
    'dist.showFirst': 'Chỉ hiện {count} thành viên đầu',
    'dist.kindLeft':
      'Đã ra khỏi HTX',
    'dist.approval.stale':
      'Bản phân phối thu nhập này không còn khớp với sổ sách: {fact}. Nếu ghi sổ sẽ bị từ chối, nên không thể duyệt.',
    'dist.approval.stalePosted':
      'Phân phối năm {year} đã được ghi sổ ({entries}), nên bản nháp này không thể ghi sổ thêm và không thể duyệt.',
    'dist.approval.staleRefused':
      'Bản nháp này không thể ghi sổ, nên không thể duyệt: {reason}',
    'dist.approval.wayOutAgain':
      'Hãy từ chối; trợ lý sẽ lập lại bản nháp.',
    'dist.approval.wayOutDiscard':
      'Hãy từ chối; trợ lý sẽ hủy bản nháp.',
    'dist.approval.wayOutReplaced':
      'Hãy từ chối; bản nháp {entry} đã khớp với sổ sách và thay thế nó.',
    'dist.approval.replacedLink': 'Yêu cầu duyệt {id}',
    'dist.approval.title':
      'Bản phân phối này đã lỗi thời.',
    'dist.approval.link':
      'Xem phân phối thu nhập năm {year}',
    'block.distributionStale':
      'bản phân phối thu nhập đã lỗi thời',
    // task g113 (issue 113 follow-ups; plan team/task/g113/plan.md).
    'dist.entry.approvalState.pending':
      '{approval} đang chờ quyết định.',
    'dist.entry.approvalState.approved':
      '{approval} đã được duyệt.',
    'dist.entry.approvalState.rejected':
      '{approval} đã bị từ chối.',
    'dist.postedMovedNote':
      'Số liệu dưới đây là sổ sách hiện nay, không phải bút toán {entry} đã ghi sổ.',
    'dist.postedMovedAsk':
      'Hãy hỏi kế toán xem phần chênh lệch có cần bút toán điều chỉnh không.',
    'dist.approval.wayOutApprovedAgain':
      'Bút toán này sẽ không được ghi sổ. Để gỡ nó, trợ lý thử ghi sổ, Pacioli từ chối, rồi trợ lý hủy bản nháp và lập lại để bạn duyệt.',
    'dist.approval.wayOutApprovedReplaced':
      'Bút toán này sẽ không được ghi sổ. Để gỡ nó, trợ lý thử ghi sổ, Pacioli từ chối, rồi trợ lý hủy bản nháp; bản nháp {entry} đã khớp với sổ sách và thay thế nó.',
    'dist.approval.wayOutApprovedDiscard':
      'Bút toán này sẽ không được ghi sổ. Để gỡ nó, trợ lý thử ghi sổ, Pacioli từ chối, rồi trợ lý hủy bản nháp.',
    'dist.monthEndStays':
      'Cho đến lúc đó, yêu cầu duyệt này vẫn còn dở dang ở đây và kỳ chưa sẵn sàng khóa.',
    'dist.fact.posted':
      'phân phối năm {year} đã được ghi sổ ({entries})',
    'dist.approval.staleApproved':
      'Bản phân phối thu nhập này không còn khớp với sổ sách: {fact}.',
    'dist.approval.stalePostedApproved':
      'Phân phối năm {year} đã được ghi sổ ({entries}).',
    'dist.approval.staleRefusedApproved':
      'Bản nháp này không còn phù hợp với năm: {reason}',
    'coop.refusal.nothingSaved':
      'Chưa lưu gì.',
    'coop.refusal.NOT_A_COOPERATIVE':
      'Công ty này chưa là hợp tác xã vào ngày {date}, nên ngày đó chưa có điều lệ hay thành viên. Để ghi sổ cho hợp tác xã, hãy đổi loại hình tổ chức thành Hợp tác xã trong Cài đặt.',
    'coop.refusal.CHARTER_PERCENT_INVALID':
      'Tỷ lệ là phần trăm từ 0 đến 100, tối đa hai chữ số thập phân (ví dụ 5 hoặc 12,5).',
    'coop.refusal.CHARTER_FUND_TWICE':
      'Quỹ {name} được nêu hai lần: mỗi quỹ chỉ nêu một lần.',
    'coop.refusal.CHARTER_FUNDS_OVER.members':
      'Các quỹ trích {percent} thu nhập từ thành viên; tổng cộng tối đa là 100%.',
    'coop.refusal.CHARTER_FUNDS_OVER.others':
      'Các quỹ trích {percent} thu nhập từ bên ngoài; tổng cộng tối đa là 100%.',
    'coop.refusal.CHARTER_INDIVISIBLE_LOW':
      'Các quỹ không chia phải trích ít nhất {floor} thu nhập từ bên ngoài đối với {kind} (Luật Hợp tác xã 2023, Điều 84). {percent} thấp hơn mức đó.',
    'coop.refusal.CHARTER_USE_SHARE_LOW':
      'Ít nhất {floor} thu nhập từ thành viên, sau khi trích quỹ, được chia theo mức sử dụng (Luật Hợp tác xã 2023, Điều 86). {percent} thấp hơn mức đó.',
    'coop.refusal.CHARTER_DATE_TAKEN':
      'Điều lệ đã có quy định có hiệu lực từ ngày {date}. Hãy chọn ngày khác.',
    'coop.refusal.CHARTER_DATE_TAKENLatest':
      'Điều lệ đã có quy định có hiệu lực từ ngày {date}. Hãy chọn ngày khác, hoặc rút lại thay đổi đó trước.',
    'coop.refusal.CHARTER_NOT_LATEST':
      'Chỉ rút lại được thay đổi mới nhất: quy định từ ngày {latest} có sau quy định từ ngày {from}. Hãy rút lại quy định đó trước.',
    'coop.refusal.CHARTER_CHANGE_UNKNOWN':
      'Thay đổi điều lệ đó không còn hiệu lực. Hãy tải lại trang để xem các thay đổi hiện nay.',
    'coop.refusal.MEMBER_ALREADY':
      '{party} đã là thành viên: {kind} từ ngày {date}. Để đổi loại thành viên, hãy dùng Đổi loại.',
    'coop.refusal.MEMBER_NOT_ADMITTED.change':
      '{party} chưa là thành viên, nên không có gì để đổi. Hãy kết nạp trước.',
    'coop.refusal.MEMBER_NOT_ADMITTED.leave':
      '{party} chưa là thành viên, nên không có việc ra khỏi HTX để ghi nhận. Hãy kết nạp trước.',
    'coop.refusal.MEMBER_DATES_ORDER':
      'Thay đổi mới nhất của {party} là từ ngày {date}; thay đổi mới phải sau ngày đó. Để sửa thay đổi mới nhất, hãy rút lại nó trước.',
    'coop.refusal.MEMBER_CHANGE_NOT_LATEST':
      'Chỉ rút lại được thay đổi mới nhất của {party}: thay đổi từ ngày {latest} có sau thay đổi từ ngày {from}. Hãy rút lại thay đổi đó trước.',
    'coop.refusal.MEMBER_CHANGE_UNKNOWN':
      'Thay đổi thành viên đó không còn hiệu lực. Hãy tải lại trang để xem các thay đổi hiện nay.',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL':
      'Các dòng vốn góp thành viên đã ghi sổ ghi tên {party} {when} ({entries}). {what} sẽ khiến các dòng đó ghi tên người không góp vốn vào ngày của chúng. {way}',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.on':
      'vào ngày {date}',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.fromTo':
      'từ ngày {from} đến ngày {to}',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.more':
      '{entries} và {count} bút toán khác',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.what.leave':
      'Ghi nhận ngày {date} là ngày cuối',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.what.change':
      'Đổi sang thành viên liên kết không góp vốn từ ngày {date}',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.what.withdraw':
      'Rút lại thay đổi từ ngày {date}',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.way.leave':
      'Hãy chọn ngày từ {last} trở đi, hoặc, nếu các bút toán đó sai, hãy nhờ trợ lý đảo chúng trước.',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.way.change':
      'Hãy chọn ngày sau {last}, hoặc, nếu các bút toán đó sai, hãy nhờ trợ lý đảo chúng trước.',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.way.withdraw':
      'Nếu thay đổi đó sai, hãy nhờ trợ lý đảo các bút toán đó trước; sau đó rút lại thay đổi, ghi nhận thay đổi đúng và cho lập lại các bút toán.',
    'coop.refusal.ACCOUNT_CLOSED':
      'Tài khoản {account} đã bị đóng. Hãy mở lại trong hệ thống tài khoản trước.',
    'coop.refusal.CHART_UNKNOWN':
      'Tài khoản của hợp tác xã được mở cạnh tài khoản {leaf} theo TT133, nhưng công ty này không có tài khoản {leaf}.',
    'assets.book.jump':
      'Tài sản không chia và quỹ',
    // task k113 (Product/UX PRODUCTUX-1): members page, one card.
    'coop.members.notCoop':
      'Công ty này không phải là hợp tác xã nên không có sổ thành viên.',
    // task k113 (Product/UX PRODUCTUX-1): members page, one card.
    'coop.members.partyHelp':
      'Một đối tác trong công ty này, theo tên hiển thị trong danh sách. Thành viên mới được agent của bạn thêm làm đối tác: hãy nhờ agent thêm họ (đúng tên này), rồi kết nạp họ tại đây.',
    'coop.members.partyUnknown':
      '“{party}” chưa là đối tác trong công ty này. Hãy nhờ agent thêm họ làm đối tác với đúng tên này, rồi kết nạp lại. Chưa có gì được lưu.',
    'coop.members.rowsTotal':
      'Các thành viên ở trên',
    'coop.members.leftHeld':
      'Thành viên đã ra khỏi hợp tác xã còn nắm giữ',
    'coop.members.withdrawOf':
      'Rút lại thay đổi của {party} từ ngày {date}',
    // task u104 (issue 104 P6): assessments, delinquent units, late fees.
    'nav.assessments': 'Phí định kỳ',
    'nav.delinquent': 'Căn nợ quá hạn',
    'assess.title': 'Lịch thu phí',
    'assess.intro': 'Cách hiệp hội thu phí các chủ căn, và những gì đã được lập nháp. Trợ lý lập hóa đơn; bạn duyệt.',
    'assess.introViewer': 'Cách hiệp hội thu phí các chủ căn, và những gì đã được lập nháp.',
    'assess.howToAsk': 'Để thu kỳ đã đến hạn, hãy nhờ trợ lý: “lập nháp các khoản phí đến hạn”. Các hóa đơn sẽ đến bạn để duyệt trong một lô.',
    'assess.none': 'Chưa có lịch thu phí. Hãy nhờ trợ lý lập một lịch: mỗi căn bao nhiêu (hoặc tổng số, chia theo tỷ lệ), bao lâu một lần, ngày lập hóa đơn và số ngày được trả.',
    'assess.noneViewer': 'Chưa có lịch thu phí.',
    'assess.special': 'Phí đặc biệt',
    'assess.ended': 'Đã kết thúc',
    'assess.dueNotDrafted': 'Đã đến hạn, chưa lập nháp: {periods}',
    'assess.dueSkipped.title': 'Các căn bị bỏ qua, chưa thu phí:',
    'assess.dueSkipped.unit': '{unit}: {why}, kỳ {periods}',
    'assess.dueSkipped.next': 'Hãy khắc phục từng căn trước (chủ căn được ghi ở trang Căn và chủ căn), rồi nhờ trợ lý “lập nháp các khoản phí đến hạn”: trợ lý sẽ thu phí các căn này.',
    'assess.next': 'Kỳ tiếp theo: {period}',
    'assess.term.amount': 'Số tiền',
    'assess.term.billed': 'Lập hóa đơn',
    'assess.term.due': 'Hạn trả',
    'assess.term.runs': 'Thời gian',
    'assess.term.item': 'Mặt hàng',
    'assess.basis.equal.monthly': '{amount} mỗi căn, mỗi tháng',
    'assess.basis.share.monthly': '{amount} mỗi tháng, chia theo tỷ lệ của từng căn',
    'assess.basis.equal.quarterly': '{amount} mỗi căn, mỗi quý',
    'assess.basis.share.quarterly': '{amount} mỗi quý, chia theo tỷ lệ của từng căn',
    'assess.basis.equal.yearly': '{amount} mỗi căn, mỗi năm',
    'assess.basis.share.yearly': '{amount} mỗi năm, chia theo tỷ lệ của từng căn',
    'assess.billed.day': 'Ngày {day} hằng tháng',
    'assess.billed.last': 'Ngày cuối tháng',
    'assess.dueSameDay': 'Ngay ngày lập hóa đơn',
    'assess.dueDays.other': '{count} ngày sau khi lập hóa đơn',
    'assess.runs.from': 'Từ {from}',
    'assess.runs.fromUntil': 'Từ {from} đến {until}',
    'assess.drafted.title': 'Các kỳ đã lập nháp',
    'assess.drafted.none': 'Chưa lập nháp kỳ nào.',
    'assess.part.posted': '{n} đã ghi sổ',
    'assess.part.waiting': '{n} chờ duyệt',
    'assess.part.discarded': '{n} đã hủy nháp',
    'assess.part.cancelled': '{n} đã hủy',
    'assess.part.skipped': '{n} bị bỏ qua',
    'assess.skip.unit': '{unit}: {why}',
    'assess.skip.whole': 'Không lập nháp được: {why}.',
    'assess.skip.code.UNIT_NO_OWNER': 'chưa có chủ căn',
    'assess.skip.code.NO_ACTIVE_UNITS': 'không có căn đang hoạt động',
    'assess.skip.code.SHARE_MISSING': 'một căn chưa có tỷ lệ',
    'assess.skip.code.SHARES_DONT_ADD_UP': 'các tỷ lệ cộng lại không bằng 100%',
    'assess.skip.code.PERIOD_LOCKED': 'kỳ đã khóa sổ',
    'assess.skip.next': 'Khi đã khắc phục, hãy nhờ trợ lý lập nháp lại kỳ {period}.',
    'assess.showAll': 'Hiện cả {count} kỳ',
    'assess.showLatest': 'Chỉ hiện 12 kỳ gần nhất',
    'delinq.title': 'Căn nợ quá hạn',
    'delinq.intro': 'Các căn có khoản phí quá hạn, theo sổ sách, nợ lâu nhất trước. Mỗi căn mở sổ chi tiết của căn.',
    'delinq.summary.other': '{count} căn có {overdue} quá hạn tại ngày {date} (tổng còn nợ {total}).',
    'delinq.none': 'Không căn nào có khoản quá hạn tại ngày {date}.',
    'delinq.col.unit': 'Căn',
    'delinq.col.owners': 'Chủ căn',
    'delinq.col.overdue': 'Tổng quá hạn',
    'delinq.col.lastPaid': 'Trả lần cuối',
    'delinq.col.lateFees': 'Phí trễ hạn',
    'delinq.noPayment': 'Chưa trả lần nào',
    'delinq.totals': 'Tất cả căn trong danh sách',
    'delinq.ruleAgent': 'Trợ lý lập nháp phí trễ hạn theo quy định này; chúng sẽ đến bạn để duyệt.',
    'delinq.noRule': 'Chưa có quy định phí trễ hạn: không lập phí trễ hạn nào.',
    'delinq.setRule': 'Đặt trong Cài đặt, Hiệp hội',
    'delinq.changeRule': 'Đổi trong Cài đặt, Hiệp hội',
    'lateFee.title': 'Phí trễ hạn',
    'lateFee.rule.both': 'Phí trễ hạn: {amount}, hoặc {percent}% khoản phí quá hạn nếu cao hơn, tính một lần cho mỗi khoản phí {grace}{min}.',
    'lateFee.rule.amount': 'Phí trễ hạn: {amount}, tính một lần cho mỗi khoản phí {grace}{min}.',
    'lateFee.rule.percent': 'Phí trễ hạn: {percent}% khoản phí quá hạn, tính một lần cho mỗi khoản phí {grace}{min}.',
    'lateFee.grace.other': 'chưa trả {count} ngày sau ngày đến hạn',
    'lateFee.graceNone': 'chưa trả sau ngày đến hạn',
    'lateFee.min': ', khi ít nhất {minimum} của khoản đó đã quá hạn',
    'lateFee.none': 'Chưa có quy định phí trễ hạn: không lập phí trễ hạn nào.',
    'lateFee.note': 'Đây là quy định riêng của hiệp hội. Điều lệ của hiệp hội và luật của tiểu bang có thể giới hạn phí trễ hạn; hãy kiểm tra trước khi đặt.',
    'lateFee.field.grace': 'Số ngày ân hạn sau ngày đến hạn',
    'lateFee.field.amount': 'Phí cố định',
    'lateFee.field.percent': 'Phần trăm trên số quá hạn',
    'lateFee.field.minimum': 'Chỉ khi số quá hạn ít nhất là',
    'lateFee.field.item': 'Mặt hàng dùng để tính phí',
    'lateFee.help.optional': 'Để trống nếu không có.',
    'lateFee.help.percent': 'Nếu có cả phí cố định, tính số lớn hơn. Để trống nếu không có.',
    'lateFee.help.item': 'Các mặt hàng ghi vào 4200 Phí trễ hạn và tiền phạt.',
    'lateFee.noItem': 'Chưa có mặt hàng nào ghi vào 4200 Phí trễ hạn và tiền phạt. Hãy nhờ trợ lý thêm một mặt hàng (ví dụ “Phí trễ hạn”), rồi đặt quy định ở đây.',
    'lateFee.err.fee': 'Hãy nhập phí cố định, phần trăm, hoặc cả hai.',
    'lateFee.err.amount': 'Một số tiền, ví dụ 25.00.',
    'lateFee.err.percent': 'Phần trăm từ 0.0001 đến 100, ví dụ 10 hoặc 1.5.',
    'lateFee.err.grace': 'Số ngày nguyên, từ 0 đến 365.',
    'lateFee.err.item': 'Hãy chọn mặt hàng.',
    'lateFee.save': 'Lưu quy định phí trễ hạn',
    'lateFee.clear': 'Xóa quy định',
    'lateFee.done': 'Đã lưu. {rule}',
    'lateFee.cleared': 'Đã xóa quy định phí trễ hạn: không lập phí trễ hạn nào.',
    'unitLedger.withdrawnBilled.other': '{invoices} vẫn tính phí cho {name}, người đã bị rút lại quyền sở hữu: hãy nhờ trợ lý lập các giấy báo có.',
    'unitLedger.withdrawnBilledFact.other': '{invoices} vẫn tính phí cho {name}, người đã bị rút lại quyền sở hữu.',
    "pitReturn.foreignInput": "Số liệu lương vẫn tính bằng VND. Với mỗi bảng lương có khấu trừ thuế, ghi chứng từ lương để đối chiếu sổ theo tỷ giá VND của chứng từ đó.",
    "pitReturn.runCol.journalEntry": "Chứng từ lương",
    "pitReturn.runColWhat.journalEntry": "Chứng từ của bảng lương này; bắt buộc khi có khấu trừ thuế trên sổ ngoại tệ.",
    "pitReturn.problem.journalEntry": "Ghi tên chứng từ lương hợp lệ.",
    "pitReturn.refused.entryRequired": "Ghi chứng từ lương cho từng bảng lương có khấu trừ thuế. Mỗi chứng từ dùng tỷ giá VND riêng.",
    "pitReturn.refused.entryInvalid": "Kiểm tra {document}: ghi chứng từ lương còn hiệu lực của {period} có hạch toán thuế khấu trừ.",
    "pitReturn.ledgerCurrency": "Đối chiếu này tính bằng {currency}. Tờ khai phía trên vẫn tính bằng VND.",
    "pitReturn.foreignLedgerTotals": "Sổ ghi khấu trừ {ledger}; bảng lương quy đổi theo tỷ giá từng chứng từ là {declared}.",
    "pitReturn.entryRate": "— {rate} VND cho một {currency}; nguồn: {source}.",
    "pitReturn.lineRate": "Tỷ giá trên dòng chứng từ",
    "pitReturn.rateChanged": "Trước đây: {rate}; nguồn: {source}.",
    "pitReturn.issue.PIT_RATE_CHANGED": "Tỷ giá VND đã thay đổi. Các chứng từ bên trên nêu tỷ giá cũ và mới; số tiền đã ghi sổ không đổi.",
    "pitReturn.problem.entryRequired": "{code} ({month}): ghi chứng từ lương tương ứng.",
    "pitReturn.issue.PIT_PAYROLL_DRAFT": "Các chứng từ này còn là bản nháp: sổ ghi nhận sau khi được duyệt và ghi sổ.",
    "vatReturn.issue.fctDeduction": "Thuế GTGT nhà thầu tại [24] là {declared} VND; chứng từ gốc ghi Nợ 1331 là {booked} VND. Nhờ kế toán kiểm tra khoản khấu trừ.",
    "vatReturn.issue.fctUndecided": "Thông tin nhà thầu {parties} chưa đầy đủ; thuế GTGT của họ chưa được tính cho đến khi thiết lập điều khoản trên trang Nhà thầu nước ngoài.",
    "citVnd.units": "Tờ khai và lựa chọn: VND. Đối chiếu sổ: {currency}.",
    "citVnd.counts": "{entered} chứng từ giữ số VND đã nhập; {converted} chứng từ quy đổi theo tỷ giá riêng.",
    "citVnd.sources": "Nguồn tỷ giá VND",
    "citVnd.now": "Tỷ giá hiện tại",
    "citVnd.before": "Tỷ giá ghi đầu tiên",
    "citVnd.rateDetails": "Hiện hoặc ẩn chi tiết tỷ giá",
    "citVnd.lineRate": "Tỷ giá trên dòng bút toán VND",
    "citVnd.showAll": "Hiện tất cả {count}",
    "citVnd.exchangeTitle": "Chênh lệch tỷ giá chưa tính",
    "citVnd.exchangeHelp": "Chênh lệch tỷ giá tự sinh chưa được tính vào kết quả và thuế VND cho đến khi kế toán xác nhận cách xử lý.",
    "citVnd.exchangeTotals.other": "{count} dòng: lãi {gains} {currency}; lỗ {losses} {currency}.",
    "citVnd.exchange.gain": "lãi",
    "citVnd.exchange.loss": "lỗ",
    "citVnd.capOmission": "Giới hạn cũng chưa tính các chênh lệch tỷ giá này.",
    "citVnd.ledgerTitle": "Đối chiếu sổ · {account} · {currency}",
    "citVnd.ledger.opening": "Số dư đầu kỳ",
    "citVnd.ledger.setAside": "Thuế TNDN đã ghi nhận",
    "citVnd.ledger.fctWithheld": "Thuế TNDN nhà thầu đã khấu trừ",
    "citVnd.ledger.paidInYear": "Thuế TNDN của công ty đã nộp trong năm",
    "citVnd.ledger.fctPaidInYear": "Thuế TNDN nhà thầu đã nộp trong năm",
    "citVnd.ledger.closing": "Số dư cuối kỳ",
    "citVnd.ledger.entries": "Bút toán thuế TNDN",
    "citVnd.ledger.payments": "Các khoản đã nộp",
    "citVnd.ledger.differences": "Biến động khác cần kiểm tra",
    "citVnd.q1Help": "Nhập VND, không nhập số {currency} trên sổ. Q1 đã ghi nhận: {amount} VND.",
    "citVnd.amountHelp": "Nhập số VND nguyên đồng. Thuế ước tính và quyết toán giữ đơn vị VND.",
    "citVnd.priorIncomplete": "Doanh thu năm trước chưa tính chênh lệch tỷ giá tự sinh. Nhờ kế toán xác nhận miễn thuế; bản xem trước không tự miễn thuế.",
    // issue 139 (task hh5): an individual landlord's page and type.
    "nav.landlord": "Tiền thuê và thuế",
    "nav.about.landlord": "Hợp đồng cho thuê, tiền thuê trong năm và thuế phải nộp.",
    "landlord.title": "Tiền thuê và thuế",
    "landlord.preview": "Bản xem trước: Pacioli tính thuế cho thuê từ các hợp đồng trợ lý của bạn ghi lại và không nộp hồ sơ. Hãy đối chiếu với kế toán trước khi khai, nộp.",
    "landlord.periodLabel": "Tờ khai",
    "landlord.periodOption": "{period} · hạn {date}",
    "landlord.period.H1": "6 tháng đầu năm {year}",
    "landlord.period.H2": "6 tháng cuối năm {year}",
    "landlord.period.year": "Năm {year}",
    "landlord.notLandlord": "Trang này dành cho cá nhân cho thuê bất động sản. Công ty này là {type}, nên không có sổ hợp đồng cho thuê ở đây.",
    "landlord.notLandlordOwner": "Nếu bạn cho thuê bất động sản với tư cách cá nhân, hãy đổi loại hình sang cá nhân cho thuê bất động sản trong Cài đặt, mục Công ty.",
    "landlord.toSettings": "Mở Cài đặt",
    "landlord.empty": "Chưa có hợp đồng cho thuê",
    "landlord.emptyHelp": "Hãy nhờ trợ lý ghi lại bất động sản và hợp đồng cho thuê. Tiền thuê và thuế trong năm sẽ hiện ở đây khi có hợp đồng.",
    "landlord.saved": "Đã lưu: số liệu đã theo lựa chọn của bạn.",
    "landlord.withheld": "Sẽ hiện lại khi đọc được số liệu, vì phần này theo lựa chọn bạn vừa lưu.",
    "landlord.unchanged": "Không có gì thay đổi: đó đã là lựa chọn của bạn.",
    "landlord.taxTitle": "{period}: tờ khai 01/BĐS (xem trước)",
    "landlord.yearRent": "Tiền thuê năm {year} của mọi hợp đồng: {amount}",
    "landlord.status.over": "Trên 01 tỷ: phải nộp thuế",
    "landlord.status.under": "Từ 01 tỷ trở xuống: không nộp thuế",
    "landlord.threshold": "Tiền thuê năm so với mức 01 tỷ đồng",
    "landlord.limit": "Bằng {percent}% mức {amount}/năm mà tiền thuê từ mức đó trở xuống không phải nộp thuế (Nghị định 68/2026, mức 01 tỷ theo Nghị định 141/2026).",
    "landlord.vat": "Thuế GTGT",
    "landlord.pit": "Thuế TNCN",
    "landlord.payBy": "khai và nộp chậm nhất {date}",
    "landlord.ownerChooses": "Chỉ chủ sở hữu chọn các mục này, trên trang này.",
    "landlord.choose": "Chọn cách khai và mức trừ",
    "landlord.change": "Đổi cách khai và mức trừ",
    "landlord.linesCaption": "Phần A tờ khai 01/BĐS, theo từng chỉ tiêu",
    "landlord.line.10": "Doanh thu cho thuê tài sản",
    "landlord.line.11": "Doanh thu được trừ (trong mức 01 tỷ)",
    "landlord.line.12": "Thuế GTGT phải nộp: [10] × 5%",
    "landlord.line.13": "Thuế TNCN từ tiền thuê: ([10] − [11]) × 5%",
    "landlord.line.14": "Tiền phạt, bồi thường nhận được",
    "landlord.line.15": "Thuế TNCN từ tiền phạt, bồi thường: [14] × 5%",
    "landlord.line.16": "Tổng thuế TNCN phát sinh: [13] + [15]",
    "landlord.line.17": "Thuế TNCN được miễn",
    "landlord.line.18": "Thuế TNCN phải nộp: [16] − [17]",
    "landlord.line.19": "Tổng số thuế phải nộp: [12] + [18]",
    "landlord.paymentsTitle": "Phần B: nơi nộp thuế, theo địa điểm bất động sản",
    "landlord.col.place": "Địa điểm",
    "landlord.col.due": "Hạn nộp",
    "landlord.formTitle": "Lựa chọn của bạn cho năm {year}",
    "landlord.filing": "Số lần khai trong năm",
    "landlord.filingTwice": "Hai lần: chậm nhất {first} cho 6 tháng đầu năm, {second} cho 6 tháng cuối năm",
    "landlord.filingOnce": "Một lần: chậm nhất {date}",
    "landlord.filingNeeded": "Hãy chọn khai một lần hay hai lần.",
    "landlord.allowance": "Hợp đồng nào được trừ mức 01 tỷ",
    "landlord.allowanceHelp": "Mọi tiền thuê đều chịu thuế 5%, nên lựa chọn này chỉ đổi nơi nộp thuế, không đổi số thuế. Để trống tất cả để dùng cách trừ của Pacioli.",
    "landlord.allowanceTenant": "{address}, do {tenant} khai thay: {amount}, theo hợp đồng",
    "landlord.allowanceRent": "Tiền thuê năm nay: {amount}",
    "landlord.placed": "Đã phân bổ {placed} trên {limit}, gồm cả số ghi trong hợp đồng khai thay",
    "landlord.suggest": "Gợi ý của Pacioli",
    "landlord.overLimit": "Tổng các mức trừ vượt {limit}. Hãy giảm bớt trước khi lưu.",
    "landlord.amountBad": "Số tiền là số đồng nguyên, ví dụ 300.000.000.",
    "landlord.save": "Lưu lựa chọn",
    "landlord.cancel": "Hủy",
    "landlord.bkTitle": "{period}: bảng kê 01/BK-BĐS, theo từng hợp đồng",
    "landlord.bkNone": "Kỳ này không có hợp đồng nào bạn tự khai trên bảng kê: bên thuê khai thay tất cả.",
    "landlord.bk.lease": "Hợp đồng [03]–[08]",
    "landlord.bk.09": "Doanh thu",
    "landlord.bk.10": "Doanh thu được trừ",
    "landlord.bk.11": "Tiền phạt, bồi thường",
    "landlord.bk.12": "Thuế GTGT",
    "landlord.bk.13": "Thuế TNCN",
    "landlord.bk.contractValue": "giá trị hợp đồng {amount}",
    "landlord.bk.total": "Tổng cộng",
    "landlord.bk.20": "Thuế TNCN được miễn",
    "landlord.bk.21": "Thuế GTGT phải nộp",
    "landlord.bk.22": "Thuế TNCN phải nộp",
    "landlord.tenantTitle": "{period}: hợp đồng bên thuê khai thay",
    "landlord.tenant.lease": "Hợp đồng",
    "landlord.tenant.rent": "Tiền thuê kỳ này",
    "landlord.tenant.allowance": "Số được trừ theo hợp đồng",
    "landlord.tenant.vat": "Thuế GTGT bên thuê nộp thay (năm)",
    "landlord.tenant.pit": "Thuế TNCN bên thuê nộp thay (năm)",
    "landlord.reg.title": "Hợp đồng và bất động sản",
    "landlord.reg.agent": "Trợ lý của bạn thêm và sửa hợp đồng, bất động sản; số liệu bên trên lấy từ đây.",
    "landlord.reg.leases": "Hợp đồng cho thuê",
    "landlord.reg.lease": "Bất động sản và bên thuê",
    "landlord.reg.term": "Thời hạn",
    "landlord.reg.rent": "Tiền thuê",
    "landlord.reg.files": "Ai khai thuế",
    "landlord.reg.deposit": "Tiền đặt cọc",
    "landlord.reg.rentMonthly": "{amount} mỗi tháng",
    "landlord.reg.rentEvery": "{amount} mỗi {months} tháng",
    "landlord.reg.rentAhead": "{amount} trả trước cho {months} tháng",
    "landlord.reg.tenantFiles": "Bên thuê khai thay",
    "landlord.reg.youFile": "Bạn tự khai",
    "landlord.reg.kind.organization": "tổ chức",
    "landlord.reg.kind.individual": "cá nhân",
    "landlord.reg.properties": "Bất động sản",
    "landlord.reg.property": "Bất động sản",
    "landlord.reg.typeCol": "Loại",
    "landlord.reg.share": "Phần sở hữu của bạn",
    "landlord.reg.prop.house": "Nhà ở",
    "landlord.reg.prop.apartment": "Căn hộ",
    "landlord.reg.prop.shortTerm": "Lưu trú ngắn ngày",
    "landlord.reg.prop.commercial": "Mặt bằng, văn phòng, kho",
    "landlord.reg.prop.land": "Đất",
    "landlord.reg.prop.otherKind": "Khác",
    "orgType.landlord": "Cá nhân cho thuê bất động sản",
    "orgType.brings.landlord": "Sổ hợp đồng cho thuê thay cho sổ kế toán doanh nghiệp: bất động sản, hợp đồng, tiền thuê năm so với mức 01 tỷ đồng, thuế GTGT và TNCN theo mẫu 01/BĐS kèm 01/BK-BĐS, ở trang Tiền thuê và thuế. Bản xem trước: Pacioli không nộp hồ sơ.",
    "forms.otherType.landlord": "{form} là mẫu theo Thông tư 133/2016, dành cho doanh nghiệp. Cá nhân cho thuê bất động sản không phải doanh nghiệp: tiền thuê và thuế ở trang riêng.",
    "forms.hiddenChart.landlord": "Cá nhân cho thuê bất động sản không phải doanh nghiệp, nên không có mẫu báo cáo nào ở đây dành cho bạn. Tiền thuê, tờ khai 01/BĐS và 01/BK-BĐS ở trang Tiền thuê và thuế.",
    "forms.landlordLink": "Mở trang Tiền thuê và thuế",
    "cit.hiddenChart.landlord": "Cá nhân cho thuê bất động sản không kê khai thuế thu nhập doanh nghiệp: bạn không phải doanh nghiệp. Thuế TNCN từ tiền thuê ở trang Tiền thuê và thuế.",
    "vatReturn.notTheirs.landlord": "Cá nhân cho thuê bất động sản không kê khai mẫu 01/GTGT: thuế GTGT từ tiền thuê kê khai trên mẫu 01/BĐS, ở trang Tiền thuê và thuế. Trang này đọc tờ khai 01/GTGT của phương pháp khấu trừ.",
    "books.intro.landlord": "Cá nhân cho thuê bất động sản ghi sổ hợp đồng cho thuê, không ghi sổ kế toán doanh nghiệp: sổ theo Thông tư 133 không có trong danh sách. Tiền thuê và thuế ở trang Tiền thuê và thuế. Bản xem trước: Pacioli không nộp hồ sơ.",
    "books.notOwn.landlord": "{book} là sổ theo Thông tư 133/2016, dành cho doanh nghiệp. Cá nhân cho thuê bất động sản không phải doanh nghiệp: hợp đồng cho thuê ở trang Tiền thuê và thuế.",
    // issue 128 (task fc1): the owner's foreign contractor choices.
    // issue 111 (task vn11): the Related parties page.
    'nav.vndRates': 'Tỷ giá VND',
    'nav.about.vndRates':
      'Tỷ giá đồng của từng chứng từ, dùng cho tờ khai bằng VND khi sổ sách ghi bằng ngoại tệ.',
    'rates.title': 'Tỷ giá VND',
    'rates.intro':
      'Sổ sách ghi bằng {currency}, còn tờ khai thuế Việt Nam bằng VND. Mỗi chứng từ bằng ngoại tệ cần có tỷ giá ra đồng.',
    'rates.preview':
      'Bản xem trước: kế toán tại Việt Nam cần xác nhận các tỷ giá trước khi nộp tờ khai. Số liệu đã ghi sổ không thay đổi.',
    'rates.notHere':
      'Trang này dành cho công ty tại Việt Nam ghi sổ bằng ngoại tệ.',
    'rates.tab.missing': 'Còn thiếu ({count})',
    'rates.tab.recorded': 'Đã ghi ({count})',
    'rates.none': 'Mọi chứng từ từ {from} đến {to} đã có tỷ giá.',
    'rates.lost.other': '{page} cần {count} chứng từ mà trang này không tìm thấy: {documents}. Có thể chứng từ đã bị hủy sau đó. Hãy mở lại {page}. Nếu tờ khai vẫn nêu tên chứng từ, hãy nhờ agent của bạn ghi tỷ giá.',
    'rates.noneNamed': 'Mọi chứng từ tờ khai cần đã có tỷ giá.',
    'rates.noneRecorded': 'Chưa ghi tỷ giá nào cho chứng từ từ {from} đến {to}.',
    'rates.ownerOnly': 'Chủ sở hữu hoặc agent của chủ sở hữu ghi các tỷ giá này.',
    'rates.chooseFirst': 'Hãy chọn loại tỷ giá ở trên, rồi nhập tỷ giá từng ngày.',
    'rates.method': 'Dùng tỷ giá nào',
    'rates.which.single':
      'Một tỷ giá cho cả hai chiều: trung bình giữa tỷ giá mua và tỷ giá bán chuyển khoản của ngân hàng',
    'rates.which.split':
      'Tỷ giá mua cho tiền vào, tỷ giá bán cho tiền ra. Mỗi tỷ giá nên chênh không quá 1% so với mức trung bình',
    'rates.which.law':
      'Thông tư 133 (Điều 52) và Thông tư 99 (tài khoản 413) cho phép dùng một tỷ giá: mức trung bình, hoặc chênh không quá 1%. Các quy định này nói về ghi sổ; chúng tôi chưa thấy quy định về tờ khai khi sổ sách ghi bằng ngoại tệ. Hãy hỏi kế toán.',
    'rates.line.single': 'Một tỷ giá trung bình',
    'rates.line.split': 'Tỷ giá mua cho tiền vào, tỷ giá bán cho tiền ra',
    'rates.source.both': 'Nguồn tỷ giá',
    'rates.source.in': 'Nguồn tỷ giá tiền vào',
    'rates.source.out': 'Nguồn tỷ giá tiền ra',
    'rates.source.help':
      'Không ghi ngày, ví dụ “Vietcombank, tỷ giá mua chuyển khoản”. Ngày của từng chứng từ được thêm vào.',
    'rates.dateWords': 'Nội dung thay cho ngày (không bắt buộc)',
    'rates.dateWords.help':
      'Dùng cho tỷ giá trung bình tuần hoặc tháng, ví dụ “trung bình tháng 8/2026”. Nội dung này thay cho ngày ở mọi dòng.',
    'rates.setup.done': 'Xong',
    'rates.setup.change': 'Thay đổi',
    'rates.side.in': 'Tiền vào',
    'rates.side.out': 'Tiền ra',
    'rates.field.both': 'Số đồng cho một {currency}, {date}',
    'rates.field.in': 'Số đồng cho một {currency}, tiền vào, {date}',
    'rates.field.out': 'Số đồng cho một {currency}, tiền ra, {date}',
    'rates.column': 'Nhập số đồng cho một đơn vị ngoại tệ.',
    'rates.result': '{rate} đồng. {amount} = {dong} đồng',
    'rates.perUnit': '{rate} đồng cho một {currency}',
    'rates.ask': '{document} là tiền vào hay tiền ra? Chứng từ không cho biết.',
    'rates.advance':
      '{amount} trong đó đã được thanh toán trước, ngày {date} ({payment}). Phần này cần giữ tỷ giá của ngày đó, nhưng Pacioli dùng một tỷ giá cho cả chứng từ: hãy hỏi kế toán.',
    'rates.source.another': 'Nguồn khác cho ngày này',
    'rates.source.day': 'Nguồn, kèm ngày',
    'rates.source.sameAgain': 'Dùng nguồn ở đầu danh sách',
    'rates.doubt.far':
      'Tỷ giá này chênh hơn 5% so với ngày {date}: {rate} đồng cho một {currency}.',
    'rates.doubt.swapped':
      'Tỷ giá này cao hơn tỷ giá tiền ra cùng ngày là {rate}. Ngân hàng mua thấp hơn bán: có phải hai tỷ giá bị đảo?',
    'rates.sure': 'Tỷ giá này đúng',
    'rates.showAll': 'Xem tất cả ({count})',
    'rates.more': 'Xem thêm {count} ngày',
    'rates.moreRows': 'Xem thêm {count}',
    'rates.daysShown': 'Đang hiện {shown}/{total} ngày',
    'rates.contractorTax':
      'Thuế nhà thầu có thể cần tỷ giá khác. Cục Thuế đã trả lời rằng dùng tỷ giá theo quy định hải quan; chúng tôi chưa thấy điều khoản nào quy định như vậy. Hãy hỏi kế toán.',
    'rates.save': 'Lưu tỷ giá',
    'rates.limit':
      'Mỗi lần lưu tối đa {max} chứng từ; các tỷ giá này dùng cho {count}. Hãy xóa tỷ giá của một số ngày rồi lưu sau.',
    'rates.noneLeft': 'Mọi chứng từ ở đây đã có tỷ giá.',
    'rates.openReturn': 'Mở {page}',
    'rates.changeFor': 'Thay đổi tỷ giá ngày {date}, {rate}',
    'rates.new': 'Số đồng cho một {currency}',
    'rates.why': 'Lý do (không bắt buộc)',
    'rates.why.help': 'Tỷ giá trước vẫn nằm trong lịch sử của từng chứng từ.',
    'rates.leave.title': 'Rời trang mà không lưu?',
    'rates.leave.yes': 'Rời trang',
    'rates.leave.stay': 'Ở lại',
    'rates.r.empty': 'Hãy nhập tỷ giá.',
    'rates.r.format': 'Không đọc được số này. Hãy viết như {example}.',
    'rates.r.zero': 'Tỷ giá phải lớn hơn 0.',
    'rates.r.decimals': 'Tối đa 9 chữ số sau dấu thập phân.',
    'rates.r.long':
      'Số này quá dài so với một tỷ giá. Hãy nhập số đồng cho một {currency}, ví dụ {example}.',
    'rates.r.twoWays':
      'Số này có thể đọc theo hai cách. Nếu là {grouped}, hãy nhập {plain}. Nếu là {decimal}, hãy nhập {decimal}.',
    'rates.r.source': 'Hãy ghi nguồn tỷ giá.',
    'rates.r.sourceLong': 'Nguồn tối đa {max} ký tự.',
    'rates.r.none': 'Chưa nhập tỷ giá nào.',
    'rates.r.meanwhile':
      '{document} đã có tỷ giá sau khi bạn mở trang này: {rate} ({source}), do {who} ghi. Chưa lưu gì, và các tỷ giá khác bạn đã nhập vẫn còn đây. {document} hiện nằm ở mục Đã ghi; hãy lưu lại cho các chứng từ khác.',
    'rates.r.meanwhileAgain':
      '{document} đã có tỷ giá khác sau khi bạn mở trang này: {rate} ({source}), do {who} ghi. Chưa lưu gì. Hãy lưu lại để thay tỷ giá đó.',
    'vatReturn.missingRates.open': 'Ghi tỷ giá VND',
    'vatReturn.missingRates.others': 'Chủ sở hữu ghi các tỷ giá này.',
    'rates.forReturn.other':
      'Cho {page}, {period}: {count} chứng từ chưa có tỷ giá',
    'rates.forPeriod.other':
      '{page}, {period}. Từ {from} đến {to} có {count} chứng từ chưa có tỷ giá',
    'rates.willHave.other':
      '{ready}/{count} chứng từ sẽ có tỷ giá',
    'rates.saved.other':
      'Đã lưu tỷ giá cho {count} chứng từ. Số ghi nhận {id}.',
    'rates.left.other':
      'Còn {count} chứng từ.',
    'rates.changes.other':
      'Thay đổi tỷ giá của {count} chứng từ',
    'rates.leave.what.other':
      'Bạn đã nhập {count} tỷ giá chưa lưu. Rời trang sẽ mất các tỷ giá này.',
    'rates.quarter': 'quý {n}/{year}',
    'rates.month': 'tháng {n}/{year}',
    'nav.relatedParties': 'Bên liên kết',
    'nav.about.relatedParties': 'Các bên liên kết với công ty, dùng cho mức trần lãi vay trên quyết toán thuế TNDN.',
    'relYear.title': 'Giao dịch với bên liên kết',
    'relYear.open': 'Giao dịch với các bên liên kết năm {year}',
    'relYear.yearSoFar': '{year}, đến nay',
    'relYear.heading': 'Năm {year}',
    'relYear.headingSoFar': 'Năm {year}, tính đến ngày {date}',
    'relYear.what': 'Đơn vị: đồng Việt Nam, chưa gồm thuế GTGT, theo giá trị ghi sổ. Dùng cho Phụ lục I nộp kèm tờ khai quyết toán thuế TNDN.',
    'relYear.none': 'Không có bên nào được đánh dấu là bên liên kết trong năm {year}.',
    'relYear.toList': 'Đến trang Bên liên kết',
    'relYear.left': 'Cần tự ghi vào dòng phù hợp trên biểu mẫu: {sums}.',
    'relYear.leftLink': 'Xem các chứng từ',
    'relYear.sold': 'bán ra {amount}',
    'relYear.bought': 'mua vào {amount}',
    'relYear.s1': '1. Các bên liên kết (Mục I)',
    'relYear.country': 'Quốc gia: {country}',
    'relYear.noCountry': 'Chưa có quốc gia',
    'relYear.taxId': 'Mã số thuế: {taxId}',
    'relYear.noTaxId': 'Chưa có mã số thuế',
    'relYear.noTransactions': 'Không phát sinh giao dịch trong năm',
    'relYear.fixCountry': 'Quốc gia được lấy từ địa chỉ của bên đó. Hãy nhờ agent thêm địa chỉ.',
    'relYear.fixTaxId': 'Hãy tự ghi mã số thuế còn thiếu vào biểu mẫu. Bên nước ngoài không có mã số thuế: biểu mẫu yêu cầu ghi rõ lý do.',
    'relYear.s3': '2. Bán ra và mua vào với bên liên kết (Mục III)',
    'relYear.col.row': 'Chỉ tiêu',
    'relYear.col.sold': 'Bán ra (3)',
    'relYear.col.bought': 'Mua vào (7)',
    'relYear.row.II': 'Tổng giá trị giao dịch phát sinh từ hoạt động liên kết',
    'relYear.row.1': 'Hàng hóa',
    'relYear.row.1.1': 'Hàng hóa hình thành tài sản cố định',
    'relYear.row.1.2': 'Hàng hóa không hình thành tài sản cố định',
    'relYear.row.2': 'Dịch vụ',
    'relYear.row.2.4.2': 'Lãi vay',
    'relYear.kinds': 'Còn phải phân loại vào các dòng {rows}: {sums}',
    'relYear.otherColumns': 'Tổng giá trị gồm cả phần chưa xếp được vào dòng nào. Các cột khác của biểu mẫu, như giá trị xác định lại và phương pháp xác định giá, do kế toán điền.',
    'relYear.rowOne': 'Dòng I của biểu mẫu (toàn bộ giao dịch của công ty) không có ở trang này: cột 3 là tổng doanh thu ở phần 4 bên dưới, cột 7 là toàn bộ chi phí trong năm.',
    'relYear.likely': 'Các mục sau nằm ở dòng 1.2 vì được khai là sản phẩm, nhưng không có phát sinh nhập xuất kho trong năm. Nếu là dịch vụ, hãy ghi vào dòng 2 trên biểu mẫu.',
    'relYear.s3left': '3. Cần tự ghi vào biểu mẫu',
    'relYear.sort': 'Dịch vụ cần phân loại',
    'relYear.sortHow': 'Sổ kế toán không cho biết từng dịch vụ thuộc loại nào. Kế toán xếp từng khoản vào một trong các dòng {rows}.',
    'relYear.unplaced': 'Chưa xếp được vào dòng nào',
    'relYear.why.otherIncome': 'Hạch toán vào thu nhập khác. Nếu là bán tài sản cố định thì ghi vào dòng 1.1.',
    'relYear.why.discount': 'Chiết khấu trên toàn hóa đơn. Hãy trừ vào các dòng tương ứng của hóa đơn này.',
    'relYear.why.invoiceRest': 'Phần hóa đơn đã hạch toán ngoài các dòng hàng, như làm tròn hoặc điểm đã dùng.',
    'relYear.why.entry': 'Không phải hóa đơn nên sổ kế toán không cho biết nội dung. Nếu không phải mua bán, hãy trừ cả khỏi tổng giá trị.',
    'relYear.why.financial': 'Nằm trên tài khoản tài chính chưa được chọn là lãi vay trên tờ khai quyết toán TNDN. Nếu là lãi vay thì ghi vào dòng 2.4.2. Nếu là cổ tức hoặc chênh lệch tỷ giá thì trừ khỏi tổng giá trị.',
    'relYear.why.severalParties': 'Bút toán có nhiều bên, nên chỉ ghi số tiền của riêng bên này, gồm cả thuế GTGT nếu có.',
    'relYear.s2': '4. Có phải lập Hồ sơ xác định giá không (Mục II, dòng 2a)',
    'relYear.revenue': 'Tổng doanh thu trong kỳ',
    'relYear.all': 'Tổng giá trị giao dịch liên kết, bán ra và mua vào',
    'relYear.under': 'điều kiện: dưới {limit}',
    'relYear.limits': 'Phải đáp ứng cả hai điều kiện. Luật còn có điều kiện và trường hợp khác, hãy hỏi kế toán trước khi đánh dấu.',
    'relYear.limitsSoFar': 'Năm chưa kết thúc nên cả hai số còn có thể tăng. Phải đáp ứng cả hai điều kiện. Luật còn có điều kiện và trường hợp khác, hãy hỏi kế toán trước khi đánh dấu.',
    'relYear.interestFrom.paid.ticked': 'Chi phí lãi vay lấy từ các tài khoản đã chọn trên tờ khai quyết toán TNDN.',
    'relYear.interestFrom.paid.all': 'Chi phí lãi vay lấy toàn bộ tài khoản 635, vì chưa chọn tài khoản nào trên tờ khai quyết toán TNDN. Chênh lệch tỷ giá trên 635 không phải là lãi vay: hãy trừ khỏi dòng 2.4.2 và tổng giá trị.',
    'relYear.interestFrom.earned.ticked': 'Lãi được hưởng lấy từ các tài khoản đã chọn ở đó.',
    'relYear.interestFrom.earned.all': 'Lãi được hưởng lấy toàn bộ tài khoản 515, vì ở đó chưa chọn tài khoản nào. Cổ tức, lợi nhuận được chia và chênh lệch tỷ giá trên 515 không phải là lãi: hãy trừ khỏi dòng 2.4.2 và tổng giá trị.',
    'relYear.checkThese': 'Cần kiểm tra',
    'relYear.loansWhy': 'Các dòng của biểu mẫu ghi giá trị bán ra và mua vào; lãi vay nằm ở dòng 2.4.2. Số tiền gốc không có dòng riêng nên được liệt kê ở đây. Khoản vay ghi trên 1388 hoặc 3388 không được liệt kê vì sổ kế toán không phân biệt với các khoản nợ khác.',
    'relYear.capitalWhy': 'Tiền góp vốn, chia lợi nhuận hoặc đầu tư không phải là bán ra hay mua vào nên biểu mẫu không có dòng riêng. Nếu có mua hoặc bán phần vốn của một công ty, hãy hỏi kế toán.',
    'relYear.check.other': 'Cần kiểm tra: {count} sản phẩm có thể là dịch vụ.',
    'relYear.s5': '5. Không tính ở trên',
    'relYear.loans': 'Gốc vay và cho vay',
    'relYear.loan.borrowed': 'đi vay {amount}',
    'relYear.loan.repaid': 'đã trả {amount}',
    'relYear.loan.lent': 'cho vay {amount}',
    'relYear.loan.collected': 'đã thu hồi {amount}',
    'relYear.capital': 'Vốn góp, lợi nhuận được chia và khoản đầu tư',
    'relYear.debit': 'Nợ {amount}',
    'relYear.credit': 'Có {amount}',
    'relYear.several': 'Phần còn lại của các bút toán có nhiều bên',
    'relYear.severalHow': 'Các bút toán này ghi tên bên liên kết cùng với bên khác, và sổ kế toán không cho biết các số tiền dưới đây là của bên nào. Nếu có lãi vay, chi phí hoặc thu nhập với bên liên kết, hãy cộng vào biểu mẫu: lãi vay ghi vào dòng 2.4.2. Khoản vay gốc và vốn không có dòng trên biểu mẫu.',
    'relYear.notInTotal': 'Số tổng không gồm các khoản ở mục “{heading}” bên dưới. Nếu có khoản nào với bên liên kết, hãy cộng thêm trước khi so sánh.',
    'relYear.accruals': 'Hóa đơn ghi vào chi phí phải trả (335)',
    'relYear.accrualsHow': 'Nếu bút toán trích trước chi phí cũng ghi tên bên này thì số tiền đã được tính hai lần trong số tổng: hãy trừ đi một lần.',
    'relYear.accrualsSaid': 'Cần kiểm tra: chi phí trên 335 có thể đã được tính hai lần trong số tổng.',
    'relYear.nameless': 'Lãi vay trên bút toán không ghi tên bên nào',
    'relYear.namelessHow': 'Nếu có khoản nào với bên liên kết, hãy cộng vào dòng 2.4.2 trên biểu mẫu. Lãi vay trên bút toán chỉ ghi tên bên không liên kết thì không được liệt kê.',
    'relYear.interest.paid': 'chi phí lãi vay {amount}',
    'relYear.interest.earned': 'lãi được hưởng {amount}',
    'relYear.interest.earnedWhole': 'lãi được hưởng {amount}',
    'relYear.interest.paidWhole': 'chi phí lãi vay {amount}',
    'relYear.source': 'Biểu mẫu: Phụ lục I ban hành kèm theo Nghị định 255/2026/NĐ-CP. Thanh toán và bù trừ công nợ không phải là giao dịch nên không được liệt kê. Hàng đã giao nhận nhưng chưa có hóa đơn được tính khi lập hóa đơn.',
    'relYear.refused.calendar': 'Năm tài chính của công ty không bắt đầu từ ngày 01/01. Trang này chỉ đọc theo năm dương lịch, như tờ khai quyết toán TNDN.',
    'relYear.refused.early': 'Biểu mẫu này áp dụng từ năm 2026.',
    'relYear.refused.micro': 'Pacioli chưa đọc giao dịch với bên liên kết trong năm cho doanh nghiệp siêu nhỏ, vì cũng chưa đọc tờ khai quyết toán TNDN của loại hình này. Hãy hỏi kế toán xem có phải nộp Phụ lục I không.',
    'relYear.refused.company': 'Trang này dành cho công ty tại Việt Nam nộp tờ khai quyết toán thuế TNDN.',
    'relYear.docs.other': '{count} chứng từ',
    'related.title': 'Bên liên kết',
    'related.intro': 'Các khách hàng, nhà cung cấp và bên khác có quan hệ liên kết với công ty, dùng cho quyết toán thuế TNDN.',
    'related.preview': 'Bản xem trước: kế toán cần xác nhận các quan hệ liên kết trước khi nộp tờ khai.',
    'related.notVietnam': 'Trang bên liên kết này dành cho công ty tại Việt Nam; công ty này không ở Việt Nam.',
    'related.list': 'Đã đánh dấu là bên liên kết',
    'related.none': 'Chưa đánh dấu bên liên kết nào.',
    'related.ended': 'Kết thúc ngày {until}',
    'related.dates.both': 'Liên kết từ ngày {since} đến hết ngày {until}',
    'related.dates.since': 'Liên kết từ ngày {since}',
    'related.dates.until': 'Liên kết đến hết ngày {until}',
    'related.dates.none': 'Không có ngày: liên kết trong toàn bộ thời gian',
    'related.mark': 'Đánh dấu bên liên kết',
    'related.ownerOnly': 'Chỉ chủ sở hữu được đánh dấu bên liên kết.',
    'related.f.title': 'Quan hệ liên kết với {party}',
    'related.f.party': 'Tên bên liên kết',
    'related.f.relationship': 'Các quan hệ liên kết',
    'related.f.another': 'Thay đổi các quan hệ này',
    'related.f.several': 'Đánh dấu tất cả trường hợp phù hợp, như trên Phụ lục I.',
    'related.f.since': 'Liên kết từ ngày (không bắt buộc)',
    'related.f.until': 'Liên kết đến hết ngày (không bắt buộc)',
    'related.f.datesHelp': 'Để trống nếu không có ngày bắt đầu hoặc ngày kết thúc: nếu cả hai đều trống, mọi năm đều được tính.',
    'related.f.add': 'Thêm {party} và lưu',
    'related.f.adding': '{party} sẽ được thêm khi lưu, và có thể được chọn làm khách hàng hoặc nhà cung cấp.',
    'related.years.shows': 'Mức trần chi phí lãi vay sẽ hiển thị trên quyết toán thuế TNDN năm {years}.',
    'related.years.hides': 'Mức trần chi phí lãi vay sẽ không còn hiển thị trên quyết toán thuế TNDN năm {years}.',
    'related.years.filed': 'Nếu đã nộp quyết toán cho năm nào trong số này, hãy hỏi kế toán trước.',
    'related.remove.help': 'Đánh dấu nhầm? Hãy bỏ đánh dấu. Nếu quan hệ đã kết thúc, hãy điền “Liên kết đến hết ngày”: mức trần lãi vay vẫn áp dụng cho năm đó.',
    'related.remove.button': 'Bỏ đánh dấu này',
    'related.remove.ask': 'Bỏ đánh dấu {party}?',
    'related.remove.ended': 'Chỉ khi bên này chưa từng có quan hệ liên kết. Quan hệ và các ngày sẽ bị xóa. Nếu quan hệ đã kết thúc, hãy giữ đánh dấu và điền “Liên kết đến hết ngày”.',
    'related.remove.yes': 'Bỏ đánh dấu',
    'related.remove.no': 'Giữ lại',
    'related.saved.marked': 'Đã lưu: {party} được đánh dấu là bên liên kết. Ghi nhận là {id}.',
    'related.saved.added': 'Đã lưu: {party} đã được thêm và đánh dấu là bên liên kết. Ghi nhận là {id}.',
    'related.saved.removed': 'Đã lưu: {party} không còn được đánh dấu là bên liên kết. Ghi nhận là {id}.',
    'related.stale': 'Không đọc lại được trang, nên danh sách bên dưới là trước khi lưu.',
    'related.backToCit': 'Quay lại quyết toán thuế TNDN',
    'related.r.party': 'Nhập tên bên liên kết.',
    'related.r.noParty': 'Không có khách hàng hay nhà cung cấp nào tên {party}. Hãy chọn trong danh sách, hoặc thêm mới.',
    'related.r.similar': '{other} đã có tên này, chỉ khác chữ hoa hoặc khoảng trắng. Hãy chọn trong danh sách.',
    'related.r.lead': '{other} đang là khách tiềm năng. Hãy nhờ agent của bạn chuyển thành khách hàng, rồi chọn ở đây.',
    'related.r.relationship': 'Hãy đánh dấu ít nhất một quan hệ liên kết.',
    'related.r.date': 'Nhập ngày theo dạng YYYY-MM-DD, hoặc để trống.',
    'related.r.until': '“Liên kết đến hết ngày” trước “Liên kết từ ngày”. Hãy sửa một trong hai.',
    'related.group.ownership': 'Sở hữu vốn',
    'related.group.money': 'Vay vốn và chuyển nhượng',
    'related.group.people': 'Điều hành và kiểm soát',
    'related.group.branches': 'Trụ sở, cơ sở thường trú và ngân hàng',
    'related.rel.dHelp': 'Không thuộc (d): tổ chức tín dụng không tham gia điều hành, kiểm soát, góp vốn, đầu tư vào bên đi vay và không cùng chịu sự điều hành, kiểm soát, góp vốn, đầu tư của một bên khác với bên đi vay; tổ chức do Nhà nước sở hữu 100% vốn điều lệ có chức năng mua, bán, xử lý nợ không tham gia điều hành, kiểm soát, góp vốn, đầu tư vào bên nợ.',
    'citReturn.cap.none': 'Mức trần chi phí lãi vay không hiển thị vì chưa đánh dấu bên liên kết nào cho năm này.',
    'citReturn.cap.except': 'Khi nào mức trần không áp dụng',
    'related.rel.a': '(a) Nắm giữ trực tiếp hoặc gián tiếp ít nhất 25% vốn góp của chủ sở hữu của công ty, hoặc ngược lại',
    'related.rel.b': '(b) Một bên thứ ba nắm giữ trực tiếp hoặc gián tiếp ít nhất 25% vốn góp của chủ sở hữu của cả hai doanh nghiệp',
    'related.rel.c': '(c) Là cổ đông lớn nhất về vốn góp của chủ sở hữu của công ty và nắm giữ trực tiếp hoặc gián tiếp ít nhất 10% tổng số cổ phần, hoặc ngược lại',
    'related.rel.d': '(d) Bảo lãnh hoặc cho công ty vay vốn, hoặc ngược lại: tổng dư nợ vay với bên đó ít nhất bằng 25% vốn góp của chủ sở hữu của bên đi vay và chiếm trên 50% tổng dư nợ trung và dài hạn của bên đi vay',
    'related.rel.dd': '(đ) Chỉ định trên 50% thành viên ban lãnh đạo điều hành hoặc nắm quyền kiểm soát của công ty, hoặc một thành viên có quyền quyết định chính sách tài chính hoặc hoạt động kinh doanh, hoặc ngược lại',
    'related.rel.e': '(e) Hai doanh nghiệp cùng có trên 50% thành viên ban lãnh đạo, hoặc cùng có một thành viên ban lãnh đạo có quyền quyết định chính sách tài chính hoặc hoạt động kinh doanh, do một bên thứ ba chỉ định',
    'related.rel.g': '(g) Hai doanh nghiệp được điều hành hoặc chịu sự kiểm soát về nhân sự, tài chính và hoạt động kinh doanh bởi các cá nhân có quan hệ gia đình với nhau',
    'related.rel.h': '(h) Có quan hệ trụ sở chính và cơ sở thường trú, hoặc cùng là cơ sở thường trú của một tổ chức, cá nhân nước ngoài',
    'related.rel.i': '(i) Cùng chịu sự kiểm soát của một cá nhân với công ty, thông qua vốn góp của cá nhân đó hoặc do cá nhân đó trực tiếp tham gia điều hành',
    'related.rel.k': '(k) Trường hợp khác: trên thực tế điều hành, kiểm soát, quyết định hoạt động sản xuất kinh doanh của công ty, hoặc ngược lại',
    'related.rel.l': '(l) Trong kỳ tính thuế: nhượng, nhận chuyển nhượng ít nhất 25% vốn góp của chủ sở hữu của công ty; hoặc vay, cho vay, mượn, cho mượn ít nhất 10% vốn góp của chủ sở hữu tại thời điểm phát sinh giao dịch với cá nhân điều hành, kiểm soát công ty hoặc người có quan hệ gia đình với cá nhân đó',
    'related.rel.m': '(m) Tổ chức tín dụng với công ty con, công ty kiểm soát hoặc công ty liên kết của tổ chức tín dụng đó',
    'related.rel.de': '(đ) hoặc (e): hãy chọn một',
    // issue 109 (task vn11): the contractor tax return 01/NTNN, by month.
    'nav.contractorReturn': 'Tờ khai thuế nhà thầu (01/NTNN)',
    'nav.about.contractorReturn': 'Thuế khấu trừ của nhà thầu nước ngoài trong tháng, lập từ sổ sách.',
    'fctTerms.backToReturn': 'Quay lại tờ khai thuế nhà thầu',
    'fctReturn.title': 'Tờ khai thuế nhà thầu (01/NTNN)',
    'fctReturn.intro': 'Thuế phải khấu trừ của nhà thầu nước ngoài cho các khoản thanh toán trong tháng.',
    'fctReturn.basis': 'Tờ khai này khai theo từng lần thanh toán; hạn nộp tờ khai và nộp thuế đều là trong 10 ngày sau ngày thanh toán. Đừng đợi đến cuối tháng: hãy hỏi kế toán trước khi thanh toán.',
    'fctReturn.basisMonth': 'Nếu công ty đã đăng ký khai theo tháng, hạn của cả hai là ngày {date}.',
    'fctReturn.monthWith': '{month} · có thanh toán hoặc thuế',
    'fctReturn.empty': 'Không có khoản thanh toán nào cho nhà thầu nước ngoài trong {month}.',
    'fctReturn.noneMarked': 'Chưa có nhà cung cấp nào được đánh dấu là nhà thầu nước ngoài.',
    'fctReturn.openContractors': 'Mở trang Nhà thầu nước ngoài',
    'fctReturn.latest': 'Đến tháng gần nhất có thanh toán, {month}',
    'fctReturn.total': 'Thuế của {month}',
    'fctReturn.vat': 'Thuế GTGT',
    'fctReturn.cit': 'Thuế TNDN',
    'fctReturn.sum': 'Tổng',
    'fctReturn.noTotal': 'Chưa có tổng số: chưa nhà thầu nào được thanh toán trong tháng này có đủ điều khoản.',
    'fctReturn.without': 'Chưa gồm {names}: còn điều khoản chưa xác định.',
    'fctReturn.withoutCount.other': 'Chưa gồm {count} nhà thầu: còn điều khoản chưa xác định.',
    'fctReturn.booksDiffer': 'Sổ sách ghi số thuế khác cho {party}.',
    'fctReturn.low': 'Thuế của {party} có thể bị thiếu: sổ sách tháng này chưa có đủ số thuế của họ.',
    'fctReturn.lowWhy': 'Giá đã gồm thuế, nên thuế được tính trên số đã thanh toán cộng số thuế ghi trong tháng này. Nếu một phần thuế nằm ở bút toán của tháng khác, số liệu ở đây bị thiếu.',
    'fctReturn.lowNext': 'Hãy tìm bút toán thuế của nhà thầu này ở tháng sau. Nếu có, hãy hỏi kế toán cần kê khai số liệu nào. Nếu không có và điều khoản đúng, hãy nhờ agent của bạn ghi số thuế còn thiếu.',
    'fctReturn.high': 'Thuế của {party} có thể bị thừa: sổ sách tháng này có nhiều thuế hơn số tính ở đây.',
    'fctReturn.highWhy': 'Giá đã gồm thuế, nên thuế được tính trên số đã thanh toán cộng số thuế ghi trong tháng này. Nếu một phần số thuế đó là của khoản thanh toán ở tháng khác, số liệu ở đây bị thừa.',
    'fctReturn.taxOnly': '{party} có thuế ghi trong tháng này nhưng không có khoản thanh toán, nên số liệu này không phải của trọn một lần thanh toán.',
    'fctReturn.taxOnlyWhy': 'Số thuế này có thể là của khoản thanh toán ở tháng khác, và số liệu của tháng đó khi ấy bị thiếu. Hãy hỏi kế toán khoản này thuộc tờ khai nào.',
    'fctReturn.lowNextNet': 'Số thuế có thể nằm ở bút toán của tháng khác. Hãy tìm ở đó trước để không ghi hai lần. Nếu không có và điều khoản đúng, hãy nhờ agent của bạn ghi số thuế còn thiếu.',
    'fctReturn.taxOnlyNextNet': 'Số thuế này có thể là của khoản thanh toán ở tháng khác, nên bút toán có thể đúng. Hãy hỏi kế toán trước khi sửa.',
    'fctReturn.loose': 'Tài khoản {account} còn có thuế không ghi tên nhà thầu, nên tổng số này có thể thiếu.',
    'fctReturn.reinsurer': 'Nếu {party} là công ty tái bảo hiểm, thuế của họ không thuộc tờ khai này mà khai theo quý trên mẫu 01/TBH, nên tổng số này bị thừa.',
    'fctReturn.see': 'Xem lý do',
    'fctReturn.seeFor': 'Xem lý do: {party}',
    'fctReturn.leftOut': 'Chưa có trong tờ khai cho đến khi xác định đủ điều khoản:',
    'fctReturn.leftOutOne': '{party}, đã thanh toán {paid}. Chưa xác định: {missing}.',
    'fctReturn.decide': 'Xác định',
    'fctReturn.decideFor': 'Xác định: {party}',
    'fctReturn.ownerDecides': 'Chủ sở hữu quyết định các điều khoản này.',
    'fctReturn.missing.vatGroup': 'tỷ lệ thuế GTGT',
    'fctReturn.missing.citLine': 'tỷ lệ thuế TNDN',
    'fctReturn.missing.priceIncludesTax': 'giá đã gồm thuế hay chưa',
    'fctReturn.missing.treatyCitReliefPercent': 'miễn giảm theo hiệp định',
    'fctReturn.col.5': 'Số tiền thanh toán',
    'fctReturn.col.6': 'Ngày thanh toán',
    'fctReturn.col.7': 'Doanh thu tính thuế GTGT',
    'fctReturn.col.8': 'Tỷ lệ thuế GTGT',
    'fctReturn.col.9': 'Thuế GTGT phải nộp',
    'fctReturn.col.10': 'Doanh thu tính thuế TNDN',
    'fctReturn.col.11': 'Tỷ lệ thuế TNDN',
    'fctReturn.col.12': 'Số thuế được miễn giảm theo hiệp định',
    'fctReturn.col.13': 'Thuế TNDN phải nộp',
    'fctReturn.col.14': 'Tổng số thuế',
    'fctReturn.grossedUp': 'Giá chưa gồm thuế, nên phần thuế được cộng vào số tiền đã thanh toán.',
    'fctReturn.ties': 'Sổ sách có cùng số thuế: GTGT {vat} ở {vatAccount}, TNDN {cit} ở {citAccount}.',
    'fctReturn.differs.vat': 'Thuế GTGT: sổ sách ghi {books} ở {account}, còn tờ khai này là {expected}.',
    'fctReturn.differs.cit': 'Thuế TNDN: sổ sách ghi {books} ở {account}, còn tờ khai này là {expected}.',
    'fctReturn.differs.next': 'Hãy xem lại điều khoản trước. Nếu điều khoản đúng, một phần thuế có thể là của khoản thanh toán ở tháng khác: hãy xem tháng đó trước khi nhờ agent của bạn sửa bút toán. Nếu không chắc bên nào sai, hãy hỏi kế toán.',
    'fctReturn.withheldIn': 'Số thuế trong sổ sách nằm ở',
    'fctReturn.withheldNowhere': 'Không có bút toán nào trong tháng khấu trừ thuế cho nhà thầu này.',
    'fctReturn.changedSince': 'Các điều khoản này được thay đổi ngày {date}, sau khi tháng này kết thúc. Nếu đã nộp tờ khai, số liệu ở đây có thể khác số đã nộp.',
    'fctReturn.terms': 'Xem điều khoản',
    'fctReturn.termsFor': 'Xem điều khoản: {party}',
    'fctReturn.idle': 'Không có thanh toán trong tháng: {names}.',
    'fctReturn.look.unattributed': '({date}) ghi {amount} vào {account} mà không có tên nhà thầu. Nếu đó là thuế của nhà thầu, hãy nhờ agent của bạn sửa bút toán để có tên nhà thầu.',
    'fctReturn.look.shared': '({date}) thanh toán chung cho {names}, nên số tiền được chia theo tỷ lệ giữa họ. Mỗi nhà thầu một bút toán thì số liệu chính xác hơn.',
    'fctReturn.look.rateChanged': 'đã được thay đổi tỷ giá VND. Số liệu ở đây dùng tỷ giá mới.',
    'fctReturn.look.possible': 'Nhà cung cấp được thanh toán bằng tiền khác đồng Việt Nam và chưa được đánh dấu là nhà thầu. Mua hàng từ nước ngoài thường không phải là việc của nhà thầu: chỉ đánh dấu những bên mà công ty khấu trừ thuế.',
    'fctReturn.form.unit': 'đơn vị tiền: đồng Việt Nam',
    'fctReturn.form.1': 'Nhà thầu',
    'fctReturn.form.2': 'Mã số thuế tại Việt Nam (nếu có)',
    'fctReturn.form.contract': 'Hợp đồng',
    'fctReturn.form.3': 'Số',
    'fctReturn.form.4': 'Ngày',
    'fctReturn.form.work': 'GTGT: {vat}. TNDN: {cit}.',
    'fctReturn.basisOpen': 'Tờ khai riêng của từng lần thanh toán nằm ngay dưới ngày thanh toán bên dưới.',
    'fctReturn.basisMonthNot': 'Khi đó các hạn ghi dưới từng lần thanh toán không áp dụng.',
    'fctReturn.dueByMonth': 'Công ty khai theo tháng: hạn nộp tờ khai và nộp thuế của tháng này đều là ngày {date}.',
    'fctReturn.holiday': 'Các hạn này đã tránh thứ Bảy và Chủ nhật. Hạn rơi vào ngày lễ cũng chuyển sang ngày làm việc liền sau.',
    'fctReturn.due': 'Hạn {date}',
    'fctReturn.wasDue': 'Đã đến hạn ngày {date}',
    'fctReturn.ownReturn': 'Tờ khai của lần này',
    'fctReturn.ownReturnFor': 'Tờ khai của lần thanh toán {name}',
    'fctReturn.noFiguresYet': 'Chưa có số liệu',
    'fctReturn.elsewhere': 'Không tính ở đây, vì tái bảo hiểm khai theo quý trên mẫu khác, 01/TBH: {names}. Pacioli không lập mẫu đó.',
    'fctReturn.onlyElsewhere': 'Trong {month} không có khoản nào thuộc tờ khai này.',
    'fctReturn.answer': 'Cho biết có phải không',
    'fctReturn.answerFor': 'Cho biết có phải tái bảo hiểm không: {party}',
    'fctReturn.accountant': 'Dành cho kế toán:',
    'fctReturn.accountant.columns': 'Các cột (2) đến (4) để trống ở đây: mã số thuế của nhà thầu tại Việt Nam, số và ngày hợp đồng.',
    'fctReturn.accountant.kinds': 'Nhà thầu có nhiều ngành kinh doanh cần một dòng cho mỗi ngành.',
    'fctReturn.accountant.airlines': 'Hãng hàng không và hãng tàu nước ngoài có mẫu riêng (01/HKNN, 01/VTNN).',
    'fctReturn.accountant.final': 'Khi kết thúc hợp đồng, chỉ cần tờ khai quyết toán (02/NTNN) nếu số thuế có thay đổi.',
    'fctReturn.payment': 'Lần thanh toán',
    'fctReturn.payment.intro': 'Thuế phải khấu trừ của nhà thầu nước ngoài trong lần thanh toán này.',
    'fctReturn.payment.total': 'Thuế của lần thanh toán này',
    'fctReturn.payment.due': 'Hạn nộp tờ khai và nộp thuế của lần thanh toán này đều là ngày {date}.',
    'fctReturn.payment.wasDue': 'Hạn nộp tờ khai và nộp thuế của lần thanh toán này là ngày {date}, nay đã qua.',
    'fctReturn.payment.byMonth': 'Công ty khai theo tháng, nên lần thanh toán này nằm trong tờ khai của {month}, hạn ngày {date}.',
    'fctReturn.payment.ifMonth': 'Nếu công ty đã đăng ký khai theo tháng, lần thanh toán này nằm trong tờ khai của tháng.',
    'fctReturn.payment.onlyElsewhere': 'Lần thanh toán này không thuộc tờ khai này.',
    'fctReturn.payment.noTotal': 'Chưa có tổng số: còn điều khoản chưa xác định.',
    'fctReturn.payment.notCompared': 'Số liệu này tính từ số tiền đã trả. Pacioli không đối chiếu với sổ sách, vì sổ sách không cho biết thuế ở {names} là của lần thanh toán nào.',
    'fctReturn.withoutFigures': 'Chưa gồm {party}: chưa có số liệu cho lần thanh toán này.',
    'fctReturn.noFigures.title': 'Chưa có số liệu cho lần thanh toán này',
    'fctReturn.noFigures.byMonth': 'Không có số liệu riêng, và cũng không cần',
    'fctReturn.noFigures.apart': 'Giá của {party} đã gồm thuế, và sổ sách không cho biết thuế trong các bút toán này là của lần thanh toán nào.',
    'fctReturn.noFigures.none': 'Giá của {party} đã gồm thuế, nhưng tháng này chưa ghi thuế cho lần thanh toán này. Thiếu số đó thì không tính được thuế.',
    'fctReturn.noFigures.payment': 'Thanh toán:',
    'fctReturn.noFigures.others': 'Lần thanh toán khác trong tháng chưa ghi thuế:',
    'fctReturn.noFigures.tax': 'Bút toán thuế:',
    'fctReturn.noFigures.file': 'Để nộp tờ khai:',
    'fctReturn.noFigures.see': 'Để xem số liệu ở đây:',
    'fctReturn.noFigures.file.apart': 'hãy hỏi kế toán khoản thuế này là của lần thanh toán nào. Kế toán có thể lập tờ khai từ các bút toán này.',
    'fctReturn.noFigures.file.none': 'hãy hỏi kế toán cần khai số nào. Kế toán có thể lập tờ khai từ bút toán này.',
    'fctReturn.noFigures.see.apart': 'khi đã biết, hãy bảo agent ghi mỗi lần thanh toán cùng thuế của chính nó vào một bút toán. Việc này cần hủy các bút toán này trước, và chủ sở hữu duyệt từng bước.',
    'fctReturn.noFigures.see.none': 'trước hết hãy tìm bút toán thuế ở tháng sau, để không ghi thuế hai lần. Sau đó bảo agent ghi lần thanh toán và thuế của nó vào một bút toán. Việc này cần hủy các bút toán đang có trước, và chủ sở hữu duyệt từng bước.',
    'fctReturn.noFigures.closed': 'Sổ sách của những ngày này đã khóa, nên chủ sở hữu phải mở lại trước.',
    'fctReturn.gone': '{name} không thanh toán cho nhà thầu nước ngoài nào trong {month}. Có thể chứng từ này đã bị hủy.',
    'fctReturn.toMonth': 'Xem {month}',
    'fctReturn.form.payment': 'Một lần thanh toán: {name} ngày {date}. Hạn nộp tờ khai và nộp thuế đều là ngày {due}.',
    'fctReturn.declares': 'Chọn cách công ty khai thuế',
    'fctReturn.byMonth.title': 'Cách công ty khai thuế',
    'fctReturn.byMonth.each': 'Theo từng lần thanh toán. Đây là quy định chung, trừ khi công ty đã đăng ký khai theo tháng.',
    'fctReturn.byMonth.in': 'Theo tháng, cho:',
    'fctReturn.byMonth.since': 'từ {month}',
    'fctReturn.byMonth.others': 'Các tháng khác khai theo từng lần thanh toán.',
    'fctReturn.byMonth.changeFor': 'Thay đổi cách công ty khai thuế',
    'fctReturn.byMonth.help': 'Chỉ chọn nếu công ty đã đăng ký với cơ quan thuế khai theo tháng. Lựa chọn này thay đổi hạn nộp trên trang này, không thay đổi số thuế.',
    'fctReturn.byMonth.none': 'Khai theo từng lần thanh toán.',
    'fctReturn.byMonth.row': 'Giai đoạn khai theo tháng {n}',
    'fctReturn.byMonth.from': 'Tháng đầu',
    'fctReturn.byMonth.stop': 'Tháng cuối',
    'fctReturn.byMonth.pick': 'Chọn tháng',
    'fctReturn.byMonth.still': 'Vẫn đang khai theo tháng',
    'fctReturn.byMonth.add': 'Công ty khai theo tháng',
    'fctReturn.byMonth.again': 'Sau đó khai theo tháng trở lại',
    'fctReturn.byMonth.remove': 'Bỏ',
    'fctReturn.byMonth.removeFor': 'Bỏ giai đoạn {n}',
    'fctReturn.byMonth.saved': 'Đã lưu. Các hạn nộp trên trang này đã đổi theo. Mã ghi nhận: {id}.',
    'fctReturn.byMonth.same': 'Không có gì thay đổi.',
    'fctReturn.link.title': 'Khoản thuế này là của lần thanh toán nào?',
    'fctReturn.link.entry': '{date}: GTGT {vat}, TNDN {cit}',
    'fctReturn.link.help': 'Hãy cho biết mỗi bút toán thuế giữ thuế của lần thanh toán nào cho nhà thầu. Khi đó tờ khai tính thuế đó cho lần thanh toán ấy.',
    'fctReturn.link.several': 'Một lần thanh toán có thể có nhiều bút toán thuế, nếu thuế được ghi thành nhiều phần.',
    'fctReturn.link.openOther': 'Mở tờ khai của {name}',
    'fctReturn.link.openEntry': 'Mở {name}',
    'fctReturn.link.open': 'Mở bút toán',
    'fctReturn.link.thisPayment': '(lần thanh toán này)',
    'fctReturn.link.paid': 'Thanh toán ngày {date}: {paid}',
    'fctReturn.link.neither': 'Không phải lần nào, hoặc chưa chắc',
    'fctReturn.link.neitherNow': 'Không phải lần nào: bỏ liên kết',
    'fctReturn.link.refused': 'Chưa lưu cho {entry}: bút toán này hoặc lần thanh toán của nó vừa thay đổi. Hãy tải lại trang để xem những gì có thể liên kết lúc này.',
    'fctReturn.link.readAgain': 'Tải lại trang',
    'fctReturn.link.stillOpen': 'Chưa có lần thanh toán nào được chỉ ra cho {names}.',
    'fctReturn.link.refusedAfter': '{error} Đã lưu trước bút toán này: {names}.',
    'fctReturn.link.saveAll': 'Lưu tất cả',
    'fctReturn.link.postsNothing': 'Chỉ chủ sở hữu lưu được việc này. Việc này không ghi sổ và không sửa bút toán nào, nhưng có thể làm thay đổi số liệu của tháng.',
    'fctReturn.link.staleHere': 'Liên kết đã lưu ngày {date} cho {entry} không còn đúng: {why}. Liên kết này không được dùng.',
    'fctReturn.link.someDay': 'một ngày trước đó',
    'fctReturn.link.why.withholdingGone': '{entry} đã bị hủy, hoặc không còn được ghi sổ trong các tháng này',
    'fctReturn.link.why.paymentGone': '{payment} đã bị hủy, hoặc không còn được ghi sổ trong các tháng này',
    'fctReturn.link.why.notOnlyTax': '{entry} không còn chỉ khấu trừ thuế của {party}',
    'fctReturn.link.why.notPaying': '{payment} không còn thanh toán cho {party}',
    'fctReturn.link.why.dates': 'ngày của {entry} không còn nằm trong khoảng từ ngày của {payment} đến cuối tháng sau đó',
    'fctReturn.link.below': 'hãy cho biết ở bên dưới mỗi bút toán thuế là của lần thanh toán nào.',
    'fctReturn.link.ownerSays': 'chủ sở hữu có thể cho biết trên trang này khoản thuế là của lần thanh toán nào.',
    'fctReturn.link.cannot.pays': '{name} cũng thanh toán cho nhà thầu, nên không liên kết được với lần thanh toán khác.',
    'fctReturn.link.cannot.shared': '{name} giữ thuế của nhiều nhà thầu, nên liên kết nó sẽ chia tách khoản thuế.',
    'fctReturn.link.cannot.before': '{name} có ngày trước lần thanh toán này, nên không thể giữ thuế của nó.',
    'fctReturn.link.cannot.elsewise': '{name} không liên kết được với lần thanh toán này.',
    'fctReturn.link.cannotThen': 'Với bút toán đó: khi đã biết, hãy bảo agent ghi mỗi lần thanh toán cùng thuế của chính nó vào một bút toán. Việc này cần hủy các bút toán này trước, và chủ sở hữu duyệt từng bước.',
    'fctReturn.link.b': 'Thuế của lần thanh toán này nằm trong {entry}, như chủ sở hữu đã cho biết ngày {date}.',
    'fctReturn.link.changeFor': 'Đổi bút toán giữ thuế của {name}',
    'fctReturn.link.moved.in': 'Đã thay đổi do liên kết lưu ngày {date}: {entry}, ghi sổ ngày {posted}, giữ thuế của {payment}, thanh toán ngày {paid}, nên được tính ở đây chứ không ở {other}.',
    'fctReturn.link.moved.out': 'Đã thay đổi do liên kết lưu ngày {date}: {entry}, ghi sổ ở tháng này ngày {posted}, giữ thuế của {payment}, thanh toán ngày {paid}, nên được tính ở {other} chứ không ở đây.',
    'fctReturn.link.vatStays': 'Thuế GTGT của nó vẫn nằm trên tờ khai thuế GTGT của {month}, tháng khấu trừ, nên hai tờ khai thể hiện khoản thuế GTGT này ở hai tháng khác nhau.',
    'fctReturn.link.filedBefore': 'Nếu đã nộp tờ khai tháng này trước ngày đó, hãy hỏi kế toán có cần khai bổ sung không.',
    'fctReturn.link.lost': 'Liên kết lưu ngày {date} giữa {entry} và {payment} không còn đúng: {why}. Tờ khai không dùng liên kết này.',
    'fctReturn.link.line': 'Thuế trong {entry}, như chủ sở hữu đã cho biết',
    'fctReturn.link.lineMoved': 'Thuế trong {entry}, ghi sổ ngày {date}, như chủ sở hữu đã cho biết',
    'fctReturn.link.lineLost': 'Liên kết với {entry} không còn đúng',
    'fctReturn.link.savedHere': 'Đã lưu: thuế trong {entry} là của lần thanh toán này. Mã ghi nhận: {id}.',
    'fctReturn.link.savedElsewhere': 'Đã lưu: thuế trong {entry} là của {payment}. Mã ghi nhận: {id}.',
    'fctReturn.link.savedRemoved': 'Đã lưu: thuế trong {entry} không còn liên kết với lần thanh toán nào. Mã ghi nhận: {id}.',
    'fctReturn.link.savedSame': 'Không có gì thay đổi với {entry}.',
    'fctReturn.link.stillNone': 'Lần thanh toán này vẫn chưa có số liệu.',
    'fctReturn.byMonth.r.from': 'Hãy chọn tháng đầu.',
    'fctReturn.byMonth.r.order': 'Tháng cuối không được trước tháng đầu.',
    'fctReturn.byMonth.r.again': 'Chỉ có thể khai theo tháng trở lại sau ít nhất một tháng khai theo từng lần thanh toán.',
    'fctReturn.byMonth.r.months': 'Pacioli không lưu được các tháng này. Hãy kiểm tra tháng đầu và tháng cuối.',
    // issue 111 (task vn11): the Foreign contractors page.
    'nav.contractorTax': 'Nhà thầu nước ngoài',
    'nav.about.contractorTax':
      'Nhà thầu nước ngoài mà công ty khấu trừ thuế, và các điều khoản để tính thuế.',
    'fctTerms.title': 'Nhà thầu nước ngoài',
    'fctTerms.intro':
      'Các nhà thầu nước ngoài mà công ty khấu trừ thuế, và các điều khoản dùng để tính thuế.',
    'fctTerms.preview':
      'Bản xem trước: kế toán tại Việt Nam cần kiểm tra các điều khoản và số thuế trước khi sử dụng.',
    'fctTerms.notVietnam':
      'Thuế nhà thầu nước ngoài dành cho công ty tại Việt Nam; công ty này không ở Việt Nam.',
    'fctTerms.rateUsed':
      'Với hóa đơn bằng ngoại tệ, Pacioli tính thuế này theo tỷ giá của khoản thanh toán. Việc tờ khai có cần tỷ giá khác hay không đang được xem xét: hãy hỏi kế toán trước khi nộp.',
    'fctTerms.vatCut':
      'Với năm 2026, thuế GTGT được tính theo tỷ lệ đầy đủ. Chưa rõ việc giảm thuế GTGT tạm thời có áp dụng cho nhà thầu bị khấu trừ thuế hay không: hãy hỏi kế toán của bạn.',
    'fctTerms.notVndBooks':
      'Sổ sách của công ty ghi bằng {currency} nên Pacioli không tự lập bút toán thuế này khi thanh toán. Các tờ khai vẫn dùng những điều khoản này.',
    'fctTerms.marked': 'Nhà thầu mà công ty khấu trừ thuế',
    'fctTerms.none': 'Công ty chưa khấu trừ thuế cho nhà cung cấp nào.',
    'fctTerms.col.party': 'Nhà cung cấp',
    'fctTerms.col.vat': 'Thuế GTGT',
    'fctTerms.col.cit': 'Thuế TNDN',
    'fctTerms.col.price': 'Giá hợp đồng',
    'fctTerms.col.relief': 'Miễn giảm TNDN',
    'fctTerms.col.actions': 'Thao tác',
    'fctTerms.price.includes': 'Đã gồm thuế',
    'fctTerms.price.excludes': 'Chưa gồm thuế',
    'fctTerms.price.excludesOn':
      'Chưa gồm thuế; phần thuế công ty chịu ghi vào {account}',
    'fctTerms.note.undecided':
      'Khi chưa xác định, Pacioli không lập thuế khi thanh toán và không đưa nhà thầu này vào các tờ khai.',
    'fctTerms.note.account':
      'Khi chưa chọn tài khoản ghi phần thuế công ty chịu, Pacioli không lập thuế khi thanh toán.',
    'fctTerms.note.kind': 'Chưa xác định đây có phải tái bảo hiểm không. Tái bảo hiểm kê khai trên tờ khai khác (01/TBH); khi chưa xác định, thuế vẫn được tính trên tờ khai 01/NTNN.',
    'fctTerms.note.reinsurance': 'Tái bảo hiểm: thuế kê khai theo quý trên tờ khai 01/TBH, không kê khai trên tờ khai thuế nhà thầu. Pacioli không lập tờ khai 01/TBH.',
    'fctTerms.changed': '{who} thay đổi ngày {date}.',
    'fctTerms.changedWhy': '{who} thay đổi ngày {date}: {why}',
    'fctTerms.changedByAgent': 'Trợ lý {who} thay đổi ngày {date}.',
    'fctTerms.changedByAgentWhy': 'Trợ lý {who} thay đổi ngày {date}: {why}',
    'fctTerms.others': 'Nhà cung cấp khác có thể là nhà thầu nước ngoài',
    'fctTerms.othersHelp':
      'Chưa đánh dấu, nhưng đã khấu trừ thuế GTGT, có trong danh sách trên tờ khai GTGT, đã lưu điều khoản, hoặc được thanh toán bằng ngoại tệ.',
    'fctTerms.why.withheld': 'Đã khấu trừ thuế GTGT',
    'fctTerms.why.onVatReturn': 'Trong danh sách tờ khai GTGT',
    'fctTerms.why.currency': 'Thanh toán bằng {currency}',
    'fctTerms.showAll': 'Hiện tất cả ({count})',
    'fctTerms.mark': 'Đánh dấu',
    'fctTerms.markFor': 'Đánh dấu: {party}',
    'fctTerms.change': 'Thay đổi',
    'fctTerms.changeFor': 'Thay đổi: {party}',
    'fctTerms.markOther': 'Đánh dấu nhà cung cấp khác',
    'fctTerms.ownerOnly': 'Chỉ chủ sở hữu được thay đổi các điều khoản này.',
    'fctTerms.f.title': 'Điều khoản của {party}',
    'fctTerms.f.party': 'Nhà cung cấp',
    'fctTerms.f.withhold':
      'Công ty có khấu trừ thuế khi thanh toán cho họ không?',
    'fctTerms.f.yes': 'Có',
    'fctTerms.f.no': 'Không',
    'fctTerms.f.vat': 'Tỷ lệ thuế GTGT',
    'fctTerms.f.cit': 'Tỷ lệ thuế TNDN',
    'fctTerms.f.undecided': 'Chưa xác định',
    'fctTerms.f.kind': 'Đây có phải tái bảo hiểm không?',
    'fctTerms.f.reinsurance': 'Có, tái bảo hiểm',
    'fctTerms.f.securitiesTransfer': 'Không, chuyển nhượng chứng khoán',
    'fctTerms.f.kindHelp': 'Tỷ lệ thuế như nhau. Tái bảo hiểm kê khai theo quý trên tờ khai khác, 01/TBH; Pacioli không lập tờ khai này.',
    'fctTerms.f.price': 'Giá hợp đồng',
    'fctTerms.f.includes': 'Đã gồm thuế (nhà thầu nhận ít hơn)',
    'fctTerms.f.excludes': 'Chưa gồm thuế (công ty trả thêm phần thuế)',
    'fctTerms.f.account': 'Tài khoản ghi phần thuế công ty chịu',
    'fctTerms.f.relief':
      'Miễn giảm thuế TNDN theo hiệp định, tính theo phần trăm',
    'fctTerms.f.reliefHelp':
      'Để 0 nếu chưa nộp hồ sơ thông báo áp dụng hiệp định thuế cho nhà thầu.',
    'fctTerms.f.why': 'Lý do (không bắt buộc)',
    'fctTerms.f.posted':
      'Các khoản thanh toán đã ghi sổ giữ nguyên số thuế đã ghi.',
    'fctTerms.f.save': 'Lưu',
    'fctTerms.f.cancel': 'Hủy',
    'fctTerms.months.range': '{from} đến {to}',
    'fctTerms.months.change':
      'Các tờ khai sau sẽ thay đổi nếu mở lại: {months}.',
    'fctTerms.months.all': 'Hiện tất cả các tháng',
    'fctTerms.months.filed':
      'Nếu đã nộp tờ khai nào trong số này, hãy hỏi kế toán trước.',
    'fctTerms.saved.nothing': 'Không có gì thay đổi.',
    'fctTerms.saved.marked': 'Đã lưu điều khoản của {party}. Ghi nhận là {id}.',
    'fctTerms.saved.unmarked':
      'Đã lưu: công ty không còn khấu trừ thuế cho {party}. Các điều khoản vẫn được giữ. Ghi nhận là {id}.',
    'fctTerms.stale':
      'Không đọc lại được trang, nên các điều khoản bên dưới là trước khi lưu.',
    'fctTerms.backToVat': 'Quay lại tờ khai GTGT',
    'fctTerms.r.party': 'Nhập tên nhà cung cấp.',
    'fctTerms.r.noParty':
      'Không có nhà cung cấp nào tên {party}. Hãy chọn trong danh sách.',
    'fctTerms.r.relief': 'Nhập số phần trăm nguyên từ 0 đến 100.',
    'fctTerms.r.account':
      'Tài khoản này không dùng để ghi thuế được. Hãy chọn tài khoản khác.',
    'fctTerms.vat.goods.name': 'Hàng hóa',
    'fctTerms.vat.services.name': 'Dịch vụ',
    'fctTerms.vat.productionTransportConstructionWithMaterials.name':
      'Sản xuất, vận tải, dịch vụ có gắn với hàng hóa, xây dựng có bao thầu nguyên vật liệu',
    'fctTerms.vat.other.name': 'Hoạt động kinh doanh khác',
    'fctTerms.vat.notSubject.name': 'Không thuộc diện chịu thuế GTGT này',
    'fctTerms.cit.services.name': 'Dịch vụ',
    'fctTerms.cit.hotelRestaurantCasinoManagement.name':
      'Quản lý nhà hàng, khách sạn, casino',
    'fctTerms.cit.servicesWithGoodsUnsplit.name':
      'Dịch vụ có gắn với hàng hóa, không tách riêng giá trị',
    'fctTerms.cit.goods.name': 'Cung cấp, phân phối hàng hóa tại Việt Nam',
    'fctTerms.cit.royalties.name': 'Tiền bản quyền',
    'fctTerms.cit.aircraftShipLease.name':
      'Thuê tàu bay, động cơ, phụ tùng tàu bay, tàu biển',
    'fctTerms.cit.machineryLease.name':
      'Thuê giàn khoan, máy móc, thiết bị, phương tiện vận tải',
    'fctTerms.cit.interest.name': 'Lãi tiền vay',
    'fctTerms.cit.securitiesReinsurance.name':
      'Chuyển nhượng chứng khoán, tái bảo hiểm ra nước ngoài',
    'fctTerms.cit.derivatives.name': 'Dịch vụ tài chính phái sinh',
    'fctTerms.cit.capitalTransfer.name': 'Chuyển nhượng vốn',
    'fctTerms.cit.constructionTransportOther.name':
      'Xây dựng, vận tải và hoạt động khác',
    'fctTerms.cit.notSubject.name': 'Không thuộc diện chịu thuế TNDN này',
    'fct.contractors.setTerms': 'Thiết lập điều khoản',
    'fct.contractors.seeTerms': 'Xem điều khoản',
    'fct.contractors.setTermsFor': 'Thiết lập điều khoản: {party}',
    'fct.contractors.seeTermsFor': 'Xem điều khoản: {party}',
    'fct.contractors.title': 'Nhà thầu nước ngoài',
    'fct.contractors.nothingToInclude':
      'Chưa lưu gì: ô đã được đánh dấu nhưng không có nhà thầu nào để đưa vào (chưa có nhà thầu nào được đánh dấu và chưa chọn nhà cung cấp nào). Hãy chọn một nhà cung cấp ở trên nếu có, hoặc bỏ đánh dấu ô để lưu danh sách là tắt.',
    'fct.contractors.on': 'Đưa thuế GTGT nhà thầu nước ngoài vào [23] và [24]',
    'fct.contractors.help':
      'Khi bật, thuế GTGT bạn đã khấu trừ thay các nhà thầu dưới đây được đưa vào [23] và [24] trong tháng khấu trừ. Lựa chọn được giữ cho các năm sau cho đến khi bạn thay đổi.',
    'fct.contractors.lineOff':
      'tắt: thuế GTGT nhà thầu nước ngoài không được đưa vào [23] và [24]',
    'fct.contractors.lineOn': 'bật, gồm {names}',
    'fct.contractors.lineOnMore': 'bật, gồm {names} và {count} nhà thầu khác',
    'fct.contractors.markedTitle':
      'Đã đánh dấu là nhà thầu nước ngoài (luôn được tính khi bật)',
    'fct.contractors.othersTitle':
      'Nhà cung cấp khác có thuế GTGT khấu trừ (đánh dấu để tính)',
    'fct.contractors.terms':
      'Thuế GTGT {vat}%, thuế TNDN {cit}%, {price}, miễn giảm theo hiệp định {treaty}%',
    'fct.contractors.priceIncludes': 'giá đã gồm thuế',
    'fct.contractors.priceExcludes': 'giá chưa gồm thuế (công ty chịu thuế)',
    'fct.contractors.undecided':
      'Chưa xác định: {fields}. Trước khi xác định, thuế GTGT của nhà thầu này chưa được tính.',
    'fct.contractors.withheldHere': 'Có thuế GTGT khấu trừ trong kỳ này',
    'fct.term.vatRate': 'thuế suất GTGT',
    'fct.term.citRate': 'tỷ lệ thuế TNDN',
    'fct.term.price': 'giá đã gồm thuế hay chưa',
    'fct.change': 'Thay đổi',
    'fct.show': 'Xem',
    'fct.payments.title': 'Các khoản nộp thuế TNDN thay nhà thầu nước ngoài',
    'fct.payments.help':
      'Đánh dấu các khoản chi từ {account} để nộp thuế TNDN đã khấu trừ của nhà thầu nước ngoài. Các khoản này không tính vào các quý của công ty, mức 80% và chỉ tiêu G2 của tờ khai năm.',
    'fct.payments.afterYearEnd': 'nộp sau 31/12',
    'fct.payments.withParty': 'kèm khoản phải trả {party}',
    'fct.payments.none':
      'Năm {year} không có khoản chi nào từ {account} có thể là khoản này.',
    'fct.gone': 'Đã lưu nhưng không còn: {names}. Đã bỏ ra.',
    'fct.from.saved': 'Đã lưu ngày {date}.',
    'fct.from.savedFor':
      'Đã lưu cho năm {year}; dùng cho các năm sau cho đến khi bạn thay đổi.',
    'fct.from.none': 'Chưa lưu gì.',
    'fct.notOwner': 'Chỉ chủ doanh nghiệp thay đổi được danh sách này.',
    'fct.saveAndShow': 'Lưu và xem',
    'fct.saved': 'Đã lưu. Ghi nhận là {id}.',
    'fct.unchanged': 'Không có gì thay đổi: đây đã là danh sách đã lưu.',
    'fct.saveFailed': 'Chưa lưu được danh sách: {why}',
    'fct.reason.contractors': 'Lưu trên trang tờ khai thuế GTGT',
    'fct.reason.payments': 'Lưu trên trang thuế TNDN tạm nộp theo quý',
    'fct.ofWhich': 'trong đó nhà thầu nước ngoài: {amount}',
    'fct.tieEntries':
      'Thuế GTGT khấu trừ thay nhà thầu nước ngoài, không tính vào [28]',
    'fct.tieEntry': '{parties}: thuế GTGT khấu trừ {vat}',
    'fct.chooseAbove': '{party}: xem mục Nhà thầu nước ngoài phía trên',
    'fct.choosePayments':
      'Đến mục Các khoản nộp thuế TNDN thay nhà thầu nước ngoài',
    'fct.choosePaymentsThere':
      'Đến mục Các khoản nộp thuế TNDN thay nhà thầu nước ngoài ở trang Thuế TNDN tạm nộp theo quý',
    'fct.issue.contractorGone':
      'Nhà thầu nước ngoài đã lưu không còn tồn tại: {parties}. Đã bỏ ra.',
    'fct.issue.paymentGone':
      'Khoản nộp thuế TNDN thay nhà thầu đã lưu không còn là khoản chi từ {account} trong năm: {names}. Đã bỏ ra.',
    'vatReturn.notFilled.23choose':
      'Chưa bao gồm thuế GTGT nhà thầu nước ngoài: chưa chọn nhà thầu nào. Chọn ở mục Nhà thầu nước ngoài phía trên.',
    'vatReturn.notFilled.23ask':
      'Chưa bao gồm thuế GTGT nhà thầu nước ngoài: chưa chọn nhà thầu nào. Nhờ chủ doanh nghiệp chọn.',
    'citQuarters.issue.CIT_FCT_PAYMENTS_UNSTATED':
      'Năm nay có thuế TNDN khấu trừ thay nhà thầu nước ngoài trên 3334, nhưng chưa chọn khoản nộp nào cho khoản này: khoản nộp như vậy đang được tính là thuế TNDN của công ty, vào mức 80%.',
    // issue 235 round 4 (task vn12): how often VAT/GST is filed.
    'citTrueUp.title': '{year}: thuế TNDN điều chỉnh đến 31/12',
    'citTrueUp.what':
      'Thuế TNDN của năm ghi nhận đến 31/12 vượt bốn quý (Nợ 821 / Có 3334). Lịch thuế chuyển khoản này, tối đa bằng số của quý 4, từ quý 4 sang phần còn lại của năm, nộp cùng tờ khai quyết toán.',
    'citTrueUp.none': 'chưa nêu',
    'citTrueUp.stated': 'Chủ doanh nghiệp đã nêu: {amount}.',
    'citTrueUp.amount': 'Số tiền (VND)',
    'citTrueUp.help': 'Để trống nếu không có. Chỉ chủ doanh nghiệp lưu được.',
    'citTrueUp.save': 'Lưu',
    'citTrueUp.saved': 'Đã lưu. Ghi nhận là {id}.',
    'citTrueUp.same': 'Không có gì thay đổi, nên không ghi nhận gì.',
    'citTrueUp.reason': 'Lưu trên trang quyết toán thuế TNDN',
    'gstF5.halves': 'Kỳ sáu tháng',
    'taxFiling.title': 'Kỳ khai thuế',
    'taxFiling.titleVat': 'Kỳ khai thuế GTGT',
    'taxFiling.titleGst': 'Kỳ kế toán GST',
    'taxFiling.noneVat':
      'Chưa lưu. Lịch thuế chưa thể ghi hạn nộp thuế GTGT cho đến khi lưu.',
    'taxFiling.noneGst':
      'Chưa lưu. Lịch thuế chưa thể ghi hạn nộp GST cho đến khi lưu.',
    'taxFiling.monthly': 'Theo tháng',
    'taxFiling.quarterly': 'Theo quý',
    'taxFiling.periodOf': 'Kỳ {n} tháng',
    'taxFiling.line': '{often} từ {month}',
    'taxFiling.span': '{from} đến {to}',
    'taxFiling.now': '(đang áp dụng)',
    'taxFiling.ended': '(đến {month})',
    'taxFiling.later': '(áp dụng sau)',
    'taxFiling.calendarVat':
      'Lịch thuế ghi hạn nộp thuế GTGT theo kỳ này. Thuế GTGT trước tháng đầu tiên được liệt kê ở đó, không có hạn.',
    'taxFiling.calendarGst':
      'Lịch thuế ghi hạn nộp GST theo kỳ này. GST trước kỳ đầu tiên được liệt kê ở đó, không có hạn.',
    'taxFiling.change': 'Thay đổi',
    'taxFiling.changeVat': 'Thay đổi kỳ khai thuế GTGT',
    'taxFiling.changeGst': 'Thay đổi kỳ kế toán GST',
    'taxFiling.help':
      'Chọn kỳ khai trước, rồi chọn thời điểm bắt đầu. Mỗi dòng áp dụng đến khi dòng sau bắt đầu.',
    'taxFiling.cleared':
      'Không còn dòng nào: lưu sẽ xóa kỳ khai, và lịch thuế sẽ không ghi hạn cho thuế này.',
    'taxFiling.row': 'Dòng {n}',
    'taxFiling.oftenLabel': 'Kỳ khai',
    'taxFiling.periodLabel': 'Kỳ',
    'taxFiling.pickOften': 'Chọn',
    'taxFiling.from': 'Bắt đầu',
    'taxFiling.fromThen': 'Đổi từ',
    'taxFiling.pickStart': 'Chọn thời điểm bắt đầu',
    'taxFiling.remove': 'Xóa',
    'taxFiling.removeFor': 'Xóa dòng {n}',
    'taxFiling.add': 'Thêm kỳ khai',
    'taxFiling.addChange': 'Thêm một lần thay đổi',
    'taxFiling.r.often': 'Chọn kỳ khai cho dòng này.',
    'taxFiling.r.start':
      'Chọn thời điểm bắt đầu cho dòng này: thời điểm cũ không khớp với kỳ khai, hoặc với dòng trước.',
    'taxFiling.reason': 'Lưu trên trang tờ khai',
    'taxFiling.saved': 'Đã lưu. Ghi nhận là {id}.',
    'taxFiling.same': 'Không có gì thay đổi, nên không ghi nhận gì.',
    'taxFiling.save': 'Lưu',
    'taxFiling.cancel': 'Hủy',
  },
});
