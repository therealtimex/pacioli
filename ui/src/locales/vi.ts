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
    'status.partly-posted': 'Đã ghi sổ một phần',
    'status.stale': 'Đã thay đổi sau yêu cầu',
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
    'lapsed.batchTitle':
      'Lô này không thể ghi sổ: một bản nháp trong lô đã bị hủy sau khi lệnh ghi sổ bị từ chối.',
    'lapsed.what': '{document} đã bị hủy lúc {at}, bởi {by}.',
    'lapsed.whatAt': '{document} đã bị hủy lúc {at}.',
    'lapsed.batchWhole':
      'Cả lô mất hiệu lực: các bản nháp còn lại chỉ ghi sổ được với một lô hoặc phê duyệt mới.',
    'lapsed.next':
      'Quyết định và chữ ký vẫn giữ nguyên. Muốn ghi sổ cần một phê duyệt mới.',
    'lapsed.refusals': 'Các lần ghi sổ bị từ chối:',
    'lapsed.refused': '{at}, {document}: {code}: {message}',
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
    'rnb.unattributed': 'Không thuộc phiếu nhập nào',
    'rnb.unattributedNone':
      'Mọi bút toán trên tài khoản đều thuộc một phiếu nhập.',
    'rnb.unattributedHelp':
      'Các bút toán trên tài khoản không thuộc phiếu nhập nào: hóa đơn ghi mà không có phiếu nhập, hoặc bút toán.',
    'rnb.toStockTie': 'Kho và sổ cái',
    // r30 (#45): a party's statement; what is overdue.
    'nav.overdue': 'Quá hạn',
    // #91: donors and acknowledgment letters.
    'nav.donors': 'Nhà tài trợ',
    'donors.title': 'Nhà tài trợ',
    'donors.intro':
      'Khoản đóng góp theo nhà tài trợ trong một năm dương lịch, giá trị hàng hóa hoặc dịch vụ trao lại, và thư xác nhận mà nhà tài trợ ở Mỹ cần (IRS Publication 1771). Trang này không ghi sổ và không sửa chứng từ nào.',
    'donors.preview': 'Bản xem trước: cần chuyên viên thuế Mỹ xem lại',
    'donors.year': 'Năm',
    'donors.check.title': 'Thư cần gửi',
    'donors.check.help':
      'Khoản đóng góp từ 250 trở lên cần thư xác nhận; khoản trên 75 mà nhà tài trợ nhận lại gì đó cần thêm phần công bố.',
    'donors.check.ok': 'Không có thư nào cần gửi cho năm {year}.',
    'donors.check.needsAck': 'cần thư xác nhận',
    'donors.check.needsDisclosure': 'cần công bố giá trị {value} đã trao lại',
    'donors.none':
      'Không có khoản đóng góp nào trong năm {year}. Hãy nhờ agent của bạn đánh dấu các tài khoản thu nhập nhận tài trợ là tài khoản đóng góp.',
    'donors.status.due': 'Cần gửi thư',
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
    'signedPosting.same': 'Chứng từ nháp vẫn ghi sổ đúng như trên.',
    'signedPosting.sameContent':
      'Chứng từ nháp không đổi từ khi xin duyệt: đây vẫn là các dòng của nó.',
    'signedPosting.partyNote':
      'Các dòng đã ký ghi tên đối tượng của chứng từ trên từng tài khoản.',
    'signedPosting.differsTitle': 'Chứng từ nháp giờ ghi sổ khác.',
    'signedPosting.differs':
      '{account}: đã duyệt {approved}, hiện tại {now}. Phê duyệt này đã cũ: hãy yêu cầu agent gửi duyệt lại.',
    'signedPosting.pricingTitle':
      'Ở trạng thái này, bản nháp sẽ bị từ chối khi ghi sổ.',
    'signedPosting.pricing':
      'Các dòng vẫn như cũ, nhưng giá hoặc phần đổi điểm thưởng đã thay đổi kể từ khi yêu cầu: {why}. Phê duyệt này đã cũ: hãy yêu cầu agent cập nhật bản nháp và xin duyệt lại.',
    'batch.itemState.missing': 'đã bị xóa',
    'batch.itemState.cancelled': 'đã hủy',
    'batch.itemState.submitted': 'đã ghi sổ',
    'batch.itemState.changed': 'đã thay đổi kể từ khi yêu cầu',
    'batch.itemState.postsDifferently': 'ghi sổ khác với khi duyệt',
    'batch.itemState.pricingChanged': 'giá đã thay đổi',
    'drift.rule.gone': 'chính sách giá {rule} cho {item} không còn nữa',
    'drift.rule.off': 'chính sách giá {rule} cho {item} đã bị tắt',
    'drift.rule.couponOnly':
      'chính sách giá {rule} cho {item} giờ chỉ áp dụng khi có mã giảm giá',
    'drift.rule.changed':
      'chính sách giá {rule} cho {item} đã thay đổi kể từ khi lập nháp',
    'drift.rule.notApplicable':
      'chính sách giá {rule} không còn áp dụng cho {item} (ngày, số lượng hoặc số tiền)',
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
    'statement.against': 'đối trừ {document}',
    'statement.kind.Invoice': 'Hóa đơn',
    'statement.kind.CreditNote': 'Hóa đơn điều chỉnh giảm',
    'statement.kind.DebitNote': 'Hóa đơn điều chỉnh tăng',
    'statement.kind.Receive': 'Phiếu thu',
    'statement.kind.Pay': 'Phiếu chi',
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
    'batch.notCurrent':
      '{count} chứng từ đã thay đổi sau yêu cầu. Phê duyệt sẽ bị từ chối; hãy yêu cầu agent gửi lại.',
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
    'doc.unbalancedShort': 'Không cân',
    'doc.cancel': 'HỦY: phê duyệt sẽ ghi bút toán đảo cho mọi dòng dưới đây.',
    'doc.post': 'Phê duyệt sẽ ghi sổ chứng từ nháp này đúng như hiển thị.',
    'doc.lines': 'Dòng sổ cái',
    'doc.linesIn': 'Dòng sổ cái (số tiền theo {currency})',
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
    'partial.writeoff':
      'Khoản xóa nợ hoặc thuế thanh toán không được liệt kê trong các dòng này.',
    'partial.discount': 'Chiết khấu không được liệt kê trong các dòng này.',
    'partial.foreign': 'Các dòng ngoại tệ hiển thị theo tiền tệ của chứng từ.',

    'field.date': 'Ngày',
    'field.entryType': 'Loại bút toán',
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
    'field.referenceId': 'Mã tham chiếu',
    'field.clearanceDate': 'Ngày thanh toán',
    'field.writeoff': 'Xóa nợ',
    'field.returnAgainst': 'Trả lại cho',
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
    'decide.confirmTitle': 'Xác nhận: {decision} {id}?',
    'decide.confirmBatch': '{documents}. Tổng Nợ {debit}, tổng Có {credit}.',
    'decide.confirmSingle': '{schemaName} {name}.',
    'decide.confirmReason': 'Lý do: {reason}',
    'decide.confirmApprove': 'Đồng ý, phê duyệt',
    'decide.confirmReject': 'Đồng ý, từ chối',
    'decide.cancel': 'Quay lại',
    'decide.sending': 'Đang gửi…',
    'decide.recorded': 'Đã ghi nhận: {decision} bởi {who} ({kind}).',
    'decide.replayed': 'Yêu cầu này đã được quyết định; không có gì thay đổi.',
    'decide.refused': 'Máy chủ từ chối quyết định: {message}',
    'decide.already': 'Đã quyết định; không thể quyết định lại ở đây.',
    'decide.notPending':
      'Yêu cầu đang ở trạng thái {status}; chỉ yêu cầu chờ duyệt mới quyết định được.',

    'review.documents': 'Chứng từ',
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
    'decide.quick.keep': 'Giữ hóa đơn: không nên hủy',
    'decide.needRejectReason': 'Hãy tự viết lý do từ chối.',
    'decide.approveCancel': 'Phê duyệt việc hủy',
    'decide.keepInvoice': 'Giữ hóa đơn',
    'decide.confirmApproveCancel': 'Có, hủy hóa đơn',
    'decide.confirmKeep': 'Có, giữ hóa đơn',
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
    'decide.needKeepReason': 'Hãy tự viết lý do giữ hóa đơn.',
    'decide.keepReasonOnApprove': 'Lý do này là để giữ hóa đơn.',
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
    'pl.compareRange':
      'Kỳ so sánh: {from} đến {to}, các kỳ theo máy chủ trả về.',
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
    'chart.title': 'Năm tài chính này',
    'chart.range':
      'Từ {from} đến {to}, đơn vị {currency}. Lấy từ báo cáo kết quả kinh doanh và sổ các tài khoản ngân hàng.',
    'chart.notStarted': 'Năm tài chính chưa bắt đầu.',
    'chart.incomeExpense': 'Doanh thu và chi phí theo tháng',
    'chart.legend': 'Chú giải',
    'chart.income': 'Doanh thu',
    'chart.expense': 'Chi phí',
    'chart.expenseHatched': 'Chi phí (gạch chéo)',
    'chart.figures': 'Xem số liệu',
    'chart.month': 'Tháng',
    'chart.netByMonth': 'Lợi nhuận theo tháng',
    'chart.netHint': 'Trên đường gốc: lãi. Dưới đường gốc: lỗ.',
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
    'statement.columns': 'Cột',
    'statement.columns.none': 'Một cột',
    'statement.columns.monthly': 'Theo tháng',
    'statement.columns.quarterly': 'Theo quý',
    'statement.columns.yearly': 'Theo năm',
    'statement.columns.costCenter': 'Theo trung tâm chi phí',
    'statement.columns.project': 'Theo dự án',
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
    'home.fiscalYear': 'năm tài chính',
    'home.waiting': 'Đang chờ phê duyệt',
    'home.waitingCount': '{what} đang chờ',
    'home.waitingCountChanged':
      '{what} đang chờ, trong đó {changed} đã thay đổi từ khi xin duyệt',
    'home.bankHidden.other':
      '{count} tài khoản ngân hàng chưa có gì nên không được hiển thị.',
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
    'home.bank': 'Tài khoản ngân hàng',
    'home.allBank': 'Tất cả dòng sao kê',
    'home.activity': 'Hoạt động gần nhất của agent',
    'home.allActivity': 'Tất cả hoạt động',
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
    'docType.SalesInvoice': 'Hóa đơn bán hàng',
    'docType.SalesInvoice.return': 'Chứng từ hàng bán trả lại',
    'docType.PurchaseInvoice': 'Hóa đơn mua hàng',
    'docType.PurchaseInvoice.return': 'Chứng từ trả lại hàng mua',
    'docType.Payment': 'Phiếu thu/chi',
    'docType.Payment.Receive': 'Phiếu thu',
    'docType.Payment.Pay': 'Phiếu chi',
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
    'settles.label': 'Cấn trừ',
    'settles.party': 'Tất cả cho {party}',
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
    'bank.truncated': 'Chỉ hiển thị {shown} dòng đầu trong {total} dòng.',
    // issue 109 (ui r141): the VAT return 01/GTGT page.
    'nav.vatReturn': 'Tờ khai thuế GTGT',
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
    'vatReturn.refused.notVietnam': 'Tờ khai thuế GTGT 01/GTGT chỉ dành cho công ty Việt Nam theo Thông tư 133.',
    'vatReturn.ticked': 'Có (đánh dấu)',
    'vatReturn.notTicked': 'Không',
    'vatReturn.period': '{declares}, {from} – {to}, đơn vị {currency}',
    'vatReturn.col.indicator': 'Chỉ tiêu',
    'vatReturn.col.label': 'Nội dung',
    'vatReturn.col.value': 'Số tiền',
    'vatReturn.source.ledger': 'Theo sổ cái (1331 trừ 33311 ngày trước kỳ)',
    'vatReturn.source.stated': 'Theo số đã nhập',
    'vatReturn.source.statedOver': 'Theo số đã nhập (sổ cái: {amount})',
    'vatReturn.secondary': 'Nguồn thứ cấp',
    'vatReturn.secondaryTitle': 'Chỉ tiêu theo nguồn thứ cấp',
    'vatReturn.secondaryWhy': '{lines} gồm doanh thu thuế suất 8% (giá trị {net}, thuế {vat}) với số thuế đã giảm: mẫu không có dòng 8%. Cách ghi này theo nguồn thứ cấp (hướng dẫn của MISA), chưa đối chiếu với văn bản gốc: cần kiểm tra.',
    'vatReturn.notFilledTitle': 'Sổ sách không cho biết (chưa điền)',
    'vatReturn.notFilled.23a': 'Hàng hóa nhập khẩu: sổ sách không đánh dấu hóa đơn mua nhập khẩu, và thuế GTGT nộp ở khâu nhập khẩu (33312) không nằm trên hóa đơn mua nào, nên hiện là chênh lệch sổ cái trên 1331.',
    'vatReturn.notFilled.32b': 'Doanh thu không tính vào giá tính thuế GTGT (ghi chú 3): sổ sách không tách riêng, nên ghi 0 trong [27].',
    'vatReturn.notFilled.34a': 'Doanh thu không thuộc phạm vi luật thuế GTGT (ghi chú 4): sổ sách không tách riêng, nên ghi 0 trong [34].',
    'vatReturn.ledgerTitle': 'Đối chiếu sổ cái',
    'vatReturn.ties': 'Khớp sổ cái',
    'vatReturn.differs': 'Chênh lệch với sổ cái',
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
    'vatReturn.issue.ledgerDiffers': 'Sổ cái chênh lệch với tờ khai: xem phần đối chiếu sổ cái.',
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
    'orgType.tt133': 'Doanh nghiệp nhỏ và vừa (Thông tư 133/2016)',
    'orgType.tt99': 'Doanh nghiệp theo Thông tư 99/2025',
    'orgType.micro': 'Doanh nghiệp siêu nhỏ (Thông tư 58/2026)',
    'orgType.household': 'Hộ kinh doanh (Thông tư 152/2025)',
    'orgType.cooperative': 'Hợp tác xã (Thông tư 71/2024)',
    'orgType.sole-proprietor': 'Cá nhân kinh doanh hoặc công ty TNHH một thành viên (single-member LLC)',
    'orgType.partnership': 'Công ty hợp danh hoặc công ty TNHH nhiều thành viên (multi-member LLC)',
    'orgType.s-corp': 'Công ty S (S corporation)',
    'orgType.c-corp': 'Công ty C (C corporation)',
    'orgType.nonprofit': 'Tổ chức phi lợi nhuận',
    'setup.orgType': 'Loại hình tổ chức',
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
    'settings.orgType.state': 'Hiện tại: {type}',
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
    'forms.statement.trialBalanceTT133': 'bảng cân đối tài khoản (TT133)',
    'forms.tie.columns': 'Dòng {line}: {leftColumn} là {leftAmount} và {rightColumn} là {rightAmount}, chênh lệch {difference}.',
    'forms.pdf': 'Lưu thành PDF',
    'credentials.read.form': 'Biểu mẫu báo cáo {form}',
    'credentials.read.formPdf': 'Biểu mẫu báo cáo {form} (PDF)',
    'vat.title': 'Bảng kê hóa đơn VAT',
    'vat.kind.sales': 'Bán ra',
    'vat.kind.purchase': 'Mua vào',
    'vat.accounts': 'Thuế VAT lấy từ {accounts}',
    'vat.col.rate': 'Thuế suất',
    'vat.col.invoices': 'Số hóa đơn',
    'vat.col.net': 'Doanh số chưa thuế',
    'vat.col.vat': 'Thuế GTGT',
    'vat.col.invoice': 'Hóa đơn',
    'vat.col.number': 'Ký hiệu / số',
    'vat.col.taxId': 'MST',
    'vat.return': 'hóa đơn điều chỉnh giảm',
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
    'credentials.owner.change': 'Đổi tên',
    'credentials.owner.set': 'Đặt tên',
    'credentials.owner.name': 'Họ và tên',
    'credentials.owner.save': 'Lưu tên',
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
    'settings.on': 'Bật',
    'settings.off': 'Tắt',
    'settings.second.title': 'Yêu cầu người duyệt thứ hai',
    'settings.second.what':
      'Khi bật, không ai được tự duyệt chứng từ mình lập trên giao diện duyệt: người khác phải duyệt. Chứng từ do agent lập không bị ảnh hưởng; chúng luôn cần người duyệt.',
    'settings.second.state': 'Hiện tại: {state}',
    'settings.second.switch': 'Cần thêm một người thứ hai duyệt',
    'settings.reason': 'Lý do (bắt buộc, lưu cùng thay đổi)',
    'settings.reasonHelp':
      'Ghi lại là thao tác của người duyệt {name} (Human).',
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
    'home.monthEnd': 'Khóa sổ cuối kỳ',
    'docPage.fromQuote': 'Lập từ báo giá',
    'settings.log.more': 'Xem cũ hơn',
    'close.title': 'Khóa sổ cuối kỳ',
    'close.intro':
      'Kiểm tra những gì còn dở dang trong kỳ, rồi khóa sổ đến ngày cuối kỳ. Không chứng từ nào ghi ngày từ ngày khóa trở về trước được ghi sổ hay hủy, cho đến khi người duyệt mở lại.',
    'close.lockedTo': 'Sổ sách đã khóa đến hết ngày {date}.',
    'close.notLocked': 'Chưa khóa sổ kỳ nào.',
    'close.lastChange': 'Thay đổi gần nhất bởi {who} lúc {at}: {reason}',
    'close.check.title': 'Trước khi khóa: những gì còn dở dang',
    'close.ready':
      'Sẵn sàng khóa {from} – {to}: không còn gì dở dang, bảng cân đối số phát sinh cân.',
    'close.notReady': 'Chưa sẵn sàng khóa {from} – {to}. Còn dở dang: {count}.',
    'close.item.drafts': 'Chứng từ nháp chưa ghi sổ: {count}',
    'close.item.drafts.ok': 'Không còn chứng từ nháp chưa ghi sổ.',
    'close.item.approvals': 'Yêu cầu duyệt chưa xong: {count}',
    'close.item.approvals.ok': 'Không còn yêu cầu duyệt chưa xong.',
    'close.item.bank': 'Dòng sao kê ngân hàng chưa đối chiếu: {count}',
    'close.item.bank.ok': 'Mọi dòng sao kê ngân hàng đã được đối chiếu.',
    'close.item.trialBalance': 'Bảng cân đối số phát sinh không cân.',
    'close.item.trialBalance.ok': 'Bảng cân đối số phát sinh cân.',
    'close.drafts': 'Chứng từ nháp ghi ngày trong kỳ: {count}',
    'close.approvals': 'Yêu cầu duyệt chưa xong của kỳ: {count}',
    'close.batchInPeriod': 'chứng từ trong kỳ: {count}',
    'close.bank': 'Dòng sao kê chưa đối chiếu: {count}',
    'close.col.document': 'Chứng từ',
    'close.col.description': 'Diễn giải',
    'close.openBank': 'Mở trang ngân hàng',
    'close.tbBalanced': 'Bảng cân đối số phát sinh của kỳ cân.',
    'close.tbNotBalanced': 'Bảng cân đối số phát sinh của kỳ không cân.',
    'close.openTb': 'Mở bảng cân đối số phát sinh',
    'close.yearEnd':
      '{date} là ngày cuối năm tài chính. Bút toán kết chuyển đã ghi sổ: {posted}. Bút toán kết chuyển còn nháp: {drafts}.',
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
    'quotes.back': '← Tất cả báo giá',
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
    'forms.choose': 'Mẫu báo cáo',
    'forms.notApplies': 'không áp dụng cho công ty này',
    'forms.asOf': 'Tại ngày',
    'forms.preview':
      'Bản xem trước, cần kế toán rà soát: đối chiếu từng số với nguồn của nó trước khi nộp.',
    'forms.col.line': 'Chỉ tiêu',
    'forms.col.code': 'Mã số',
    'forms.col.note': 'Thuyết minh',
    'forms.col.trace': 'Nguồn số liệu',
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
    'tax.intro':
      'Các mẫu thuế dùng trên dòng hóa đơn: tài khoản và thuế suất từng dòng, nơi sử dụng và lịch sử thay đổi. Ở đây chỉ để xem.',
    'tax.total': 'Tổng {rate}',
    'tax.frozen': 'Đã khóa: dùng trên chứng từ đã ghi sổ',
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
    'unit.lineStock': '{quantity} giá {rate} theo đơn vị tồn kho',
    'forms.tie.title': 'Mẫu này không khớp: kiểm tra số liệu trước khi nộp.',
    'forms.tie.line':
      '{column}: chỉ tiêu {left} là {leftAmount} và chỉ tiêu {right} là {rightAmount}, chênh lệch {difference}.',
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
      'Nonprofit (net assets): cho hội hoặc tổ chức từ thiện. Tài sản thuần thay cho vốn chủ sở hữu, cùng Báo cáo hoạt động và Báo cáo tình hình tài chính. Không thể đổi hệ thống tài khoản sau này.',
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
    'nav.assets': 'Tài sản cố định',
    'nav.schedules': 'Trả trước & chưa thực hiện',
    'tie.account': 'Tài khoản',
    'tie.ledger': 'Sổ cái',
    'tie.difference': 'Chênh lệch',
    'assets.title': 'Sổ tài sản cố định',
    'assets.intro':
      'Tài sản cố định tại một ngày: nguyên giá, hao mòn lũy kế, giá trị còn lại, và đối chiếu với sổ cái.',
    'assets.asOf': 'Tại ngày',
    'assets.none': 'Không có tài sản nào trong sổ tại ngày {date}.',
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
    'loyalty.expires': 'Hết hạn',
    'loyalty.invoiceTotal': 'Tổng hóa đơn',
    'loyalty.state.active': 'Có thể đổi',
    'loyalty.state.expired': 'Đã hết hạn',
    'loyalty.state.redeemed': 'Đã đổi',
    'loyalty.state.later': 'Sau ngày này',
    'loyalty.pointsLink': 'Điểm thân thiết',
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
    'stock.ledger.intro':
      'Mọi bút toán kho theo thứ tự tính giá: nhập hoặc xuất, giá trị tăng giảm, và số dư sau đó.',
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
    'stock.tie.accounts': 'Các tài khoản hàng tồn kho',
    'stock.col.location': 'Kho',
    'stock.col.value': 'Giá trị',
    'stock.col.date': 'Ngày',
    'stock.col.valueChange': 'Giá trị nhập/xuất',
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
      'Bản nháp hóa đơn, phiếu thu và phiếu xuất kho của lượt bán bị hủy bỏ, và việc ai hủy bỏ, vì sao được ghi lại. Lượt bán trong cùng ca được hoàn tác theo cách này, không phải bằng hàng trả lại.',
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
    'till.section.even': 'Số tiền mặt đếm được bằng số dự kiến.',
    'till.section.sales': 'Bán hàng',
    'till.section.salesCount.other': '{count} lượt bán',
    'till.section.returns': 'Hàng trả lại',
    'till.section.returnsCount.other': '{count} lượt trả lại',
    'till.section.discounts': 'Chiết khấu',
    'till.section.taxes': 'Thuế',
    'till.section.loyalty': 'Điểm thưởng đã dùng',
    'till.section.loyaltyValue': '{points} điểm · {amount}',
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
    'till.sessions.status': 'Trạng thái',
    'till.sessions.all': 'Tất cả',
    'till.sessions.none': 'Chưa có ca bán hàng nào.',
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
    'till.session.closedBy': '{name} đã kiểm đếm và đóng ca, {at}.',
    'till.session.cashAccount': 'Tài khoản tiền mặt: {account}.',
    'till.session.superseded':
      'Lô {batch} đã được thay bằng một yêu cầu mới hơn và không thể duyệt nữa. Lô cần duyệt:',
    'till.session.asked': 'Đã xin duyệt lại:',
    'till.session.requestAgain': 'Xin duyệt lại',
    'till.session.againHelp':
      'Lô của ca này không thể ghi sổ như hiện tại (đã thay đổi, bị từ chối, hoặc được duyệt bằng mã người duyệt trước đây). Hãy xin duyệt lại: lô mới lấy các bản nháp của ca như hiện tại, lô cũ được gác lại.',
    // #21 r33: the till routes (master b4224dc3).
    // r44: the core's default payment methods and unit, in words.
    'till.method.Cash': 'Tiền mặt',
    'till.method.Bank': 'Ngân hàng',
    'till.method.Transfer': 'Chuyển khoản',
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
    'till.close.nothing':
      'Ca này không bán gì: đóng ca không cần phê duyệt và không ghi sổ gì.',
    'till.close.nothingCounted': 'Đã đếm: {amount}.',
    'till.close.sendEmpty': 'Đóng ca',
    'till.close.confirmBodyEmpty':
      'Ca kết thúc ngay: giao dịch sau đó thuộc ca tiếp theo. Ca không bán gì và tiền đếm khớp, nên không có gì để phê duyệt hay ghi sổ; số đếm được lưu lại.',
    'till.close.closedEmpty':
      'Ca {session} đã đóng. Ca không bán gì và tiền đếm ({amount}) khớp, nên không có gì để phê duyệt hay ghi sổ.',
    'till.close.toSession': 'Xem ca',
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
    'till.refusal.COUNT_RECORDED':
      'Ca này đã được đếm với một số đếm khác. Số đếm đã ghi được giữ nguyên: hãy yêu cầu lại với số đếm đó.',
    'till.refusal.DIFFERENCE_CHANGED':
      'Chênh lệch đã thay đổi kể từ lúc kiểm tra (có giao dịch hoặc hàng trả lại mới được ghi). Hãy kiểm tra lại số đếm rồi đóng ca.',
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
      'Từng ngân sách so với sổ sách, theo tài khoản và tháng. Agent lập ngân sách (set_budget); trang này chỉ hiển thị, không thay đổi gì.',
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
    'budgets.cumulative': 'Lũy kế',
    'budgets.help':
      'Thực tế là phát sinh trên sổ cái trong từng tháng, theo chiều của chính tài khoản (chi phí và tài sản: Nợ − Có; doanh thu, nợ phải trả và vốn chủ sở hữu: Có − Nợ). Chênh lệch = thực tế − ngân sách: lớn hơn 0 là vượt ngân sách, nhỏ hơn 0 là dưới ngân sách. Tài khoản tổng hợp là tổng các tài khoản con. Bút toán kết chuyển cuối năm không tính vào doanh thu và chi phí, như trong báo cáo kết quả kinh doanh.',
    'budgets.balanceSheetNote':
      'Với tài khoản trên bảng cân đối kế toán (tài sản, nợ phải trả, vốn chủ sở hữu), thực tế là phát sinh thuần trong kỳ, không phải số dư.',
    'budgets.subtree': 'Chỉ {account} và các tài khoản con.',
    'budgets.allAccounts': 'Xem tất cả tài khoản',
    'budgets.noRows':
      'Không có ngân sách hay phát sinh nào trên các tài khoản này trong các tháng này.',
    'budgets.narrow':
      'Trên màn hình hẹp, mỗi tài khoản hiển thị số cộng của các tháng đã chọn. Chọn tối đa ba tháng để xem theo từng tháng.',
    'budgets.account': 'Tài khoản',
    'budgets.monthsEach': '{figure} theo tháng',
    'budgets.monthsRunning': '{figure} lũy kế theo tháng',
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
    'budgets.over': 'vượt ngân sách {amount}',
    'budgets.under': 'dưới ngân sách {amount}',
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
      'Nội dung đã duyệt không thay đổi, nên phê duyệt vẫn còn hiệu lực. Hãy đề nghị agent mở lại tài khoản (set_account_disabled) rồi ghi sổ. Hoặc đề nghị agent hủy chứng từ nháp: khi đó phê duyệt hết hiệu lực.',
    'disabled.whatBatch':
      'Nội dung đã duyệt không thay đổi, nên phê duyệt lô vẫn còn hiệu lực. Hãy đề nghị agent mở lại tài khoản (set_account_disabled) rồi ghi sổ. Hoặc đề nghị agent hủy chứng từ nháp: khi đó cả lô hết hiệu lực, các chứng từ còn lại cần yêu cầu duyệt mới.',
    'disabled.whatPending':
      'Không thể phê duyệt khi tài khoản đang ngừng sử dụng. Hãy đề nghị agent mở lại tài khoản (set_account_disabled), hoặc sửa chứng từ nháp.',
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
    'forms.statement.gstr3b': 'GSTR-3B',
    // #47: sales and purchase orders.
    'nav.orders': 'Đơn hàng',
    'docType.SalesOrder': 'Đơn bán hàng',
    'docType.PurchaseOrder': 'Đơn mua hàng',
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
    'orders.back': '← Đơn hàng',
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
    'draft.issue.itemTwice':
      'Mặt hàng này đã có ở dòng {n}, cùng trung tâm chi phí và dự án: hãy gộp hai dòng, hoặc chọn cho dòng này trung tâm chi phí hay dự án khác.',
    'dims.refused.group':
      'Trung tâm chi phí này là một nhóm: hãy chọn một trung tâm bên dưới nó.',
    'dims.refused.disabled': 'Trung tâm chi phí này đã bị tắt.',
    'dims.refused.projectClosed': 'Dự án này đã đóng.',
    'dims.refused.projectDisabled': 'Dự án này đã bị tắt.',
    'dims.refused.balanceSheet':
      'Trung tâm chi phí hoặc dự án chỉ dùng cho dòng doanh thu hoặc chi phí; tài khoản của dòng này không phải.',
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
    'cashiers.title': 'Thu ngân',
    'cashiers.intro':
      'Mỗi thu ngân đăng nhập vào quầy bằng mã riêng. Mã này chỉ mở quầy thu ngân: không phê duyệt, không sổ sách. Bạn có thể thu hồi bất cứ lúc nào.',
    'cashiers.list': 'Thu ngân của công ty này',
    'cashiers.none':
      'Chưa có thu ngân nào. Khi chưa thêm, quầy chỉ mở bằng mã đăng nhập của bạn.',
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
    'nav.group.books': 'Sổ sách',
    'nav.group.manage': 'Quản lý',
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
    'inbox.atTill': 'tại quầy',
    'inbox.daysAgo.other': '{count} ngày trước',
    'inbox.posted': 'Đã ghi sổ {posted}/{documents}',
    'inbox.agentNote': 'Agent:',
    'inbox.tillSession': 'Đóng ca',
    'inbox.shown': 'Hiển thị {shown}/{total}',
    'inbox.showMore': 'Xem thêm',
    'inbox.n.SalesInvoice.other': '{count} hóa đơn bán hàng',
    'inbox.n.SalesInvoice.return.other': '{count} chứng từ hàng bán trả lại',
    'inbox.n.PurchaseInvoice.other': '{count} hóa đơn mua hàng',
    'inbox.n.PurchaseInvoice.return.other': '{count} chứng từ trả lại hàng mua',
    'inbox.n.Payment.other': '{count} phiếu thu/chi',
    'inbox.n.Payment.Receive.other': '{count} phiếu thu',
    'inbox.n.Payment.Pay.other': '{count} phiếu chi',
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
    'settings.zone.state': 'Hiện tại: {zone}',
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
    'restrictions.status.open': 'Còn số dư',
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
    'restrictions.none':
      'Không có hạn chế nào còn số dư. Trợ lý của bạn ghi một khoản tài trợ có hạn chế bằng cách chọn hạn chế trên dòng thu.',
    'restrictions.noneAll': 'Không có hạn chế nào của nhà tài trợ ở đây.',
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
    'restrictions.refusal.RESTRICTION_DISABLED':
      '"{restriction}" đã ngừng dùng.',
    'restrictions.refusal.RESTRICTION_NOT_FOUND':
      '"{restriction}" không tồn tại.',
    'restrictions.refusal.PACK_REQUIRED':
      'Hạn chế của nhà tài trợ chỉ dùng cho công ty theo hệ thống tài khoản US nonprofit.',
    'draft.col.donorRestriction': 'Hạn chế của nhà tài trợ',
    'draft.restrictionNone': 'Không có hạn chế của nhà tài trợ',
  },
});
