/**
 * Authoritative Knowledge Base for Hanoi Artisan Bridge (HAB)
 * Grounded in docs/prd.md and system specifications.
 * The LLM uses this context to answer platform questions accurately without hallucinations.
 */

export interface KnowledgeItem {
  id: string
  topics: string[]
  titleVi: string
  titleEn: string
  contentVi: string
  contentEn: string
  /** What the Agency reads when this item answers a question; contentVi when absent. contentVi may be written as
   * guidance for the model (jade 22/12: the scope item was once shown word for word). */
  answerVi?: string
}

/** The text shown to the Agency for a knowledge item. */
export function knowledgeAnswerVi(item: KnowledgeItem): string {
  return item.answerVi ?? item.contentVi
}

export const PLATFORM_KNOWLEDGE_BASE: KnowledgeItem[] = [
  {
    id: 'platform_overview',
    topics: ['overview', 'hanoi artisan bridge', 'hab', 'giới thiệu', 'là gì', 'muc dich', 'purpose'],
    titleVi: 'Giới thiệu Hanoi Artisan Bridge',
    titleEn: 'About Hanoi Artisan Bridge',
    contentVi:
      'Hanoi Artisan Bridge (HAB) là nền tảng B2B chính thức kết nối các Công ty lữ hành (Tour Agencies) với các Xưởng thủ công và Nghệ nhân bậc thầy đã được UBND xác minh tại các làng nghề truyền thống Hà Nội. Nền tảng giúp điều phối tour văn hóa chuẩn xác, kiểm tra lịch trống và bảo tồn giá trị làng nghề.',
    contentEn:
      'Hanoi Artisan Bridge (HAB) is an official B2B platform connecting Tour Agencies with verified traditional artisan workshops and master craftsmen in Hanoi craft villages. It enables authentic cultural tour coordination, real-time availability checks, and cultural heritage preservation.',
  },
  {
    id: 'how_matching_works',
    topics: ['ai matching', 'ghép tour', 'hoạt động', 'cách thức', 'quy trình', 'how it works', 'matching engine'],
    titleVi: 'Quy trình hoạt động của AI Tour Matching',
    titleEn: 'How AI Tour Matching Works',
    contentVi:
      'Hệ thống lọc các xưởng đã xác minh dựa trên nghề, số khách, ngân sách và ngày đi mà bạn nêu, sau đó xếp hạng theo mức độ phù hợp và AI viết lý do gợi ý dựa trên dữ liệu thực tế của từng xưởng. Đại lý có thể xem lịch trống, nhắn tin (Chat) hoặc bấm "Xin báo giá" trực tiếp với xưởng.',
    contentEn:
      'The system filters verified workshops based on the craft, group size, budget, and travel date you provide, ranks eligible options by fit, and uses AI to write recommendation reasons from actual workshop data. Agencies can check availability, chat, or request a quote directly.',
  },
  {
    id: 'fit_score_calculation',
    topics: ['fit score', 'điểm phù hợp', 'tính điểm', 'công thức', 'scoring', 'how score calculated', 'weights'],
    titleVi: 'Cách tính điểm phù hợp (Fit Score)',
    titleEn: 'How Fit Score is Calculated',
    contentVi:
      'Fit Score (thang điểm 0 - 100) chỉ chấm các xưởng đã qua bộ lọc (nghề, số khách, ngân sách sau giảm giá nhóm, ngày còn chỗ) và gồm 5 phần:\n- Độ phù hợp trải nghiệm & nghề (30%): đúng nghề và đúng loại hoạt động (tự làm hay tham quan) mà đoàn cần.\n- Tuyến đường (25%): khoảng cách từ điểm đón.\n- Số tour đã hoàn thành (20%): xưởng mới bắt đầu ở mức trung lập 70 điểm và tăng dần theo số tour hoàn thành.\n- Lịch ngày đi (15%): ngày còn trống được điểm cao hơn ngày đang có đoàn khác giữ chỗ.\n- Tín hiệu từ chính công ty lữ hành (10%): những xưởng bạn từng quan tâm.\nNgày đã kín chỗ không được gợi ý; xưởng của nghề bạn chọn luôn đứng trước xưởng nghề khác.',
    contentEn:
      'Fit Score (0-100) only ranks workshops that passed the filters (craft, group size, budget after group discount, a free slot on the date) and has 5 parts:\n- Experience & craft fit (30%): the requested craft and activity kind (hands-on or sightseeing).\n- Route (25%): distance from the pickup point.\n- Completed tours (20%): a new workshop starts at a neutral 70 and rises with completed tours.\n- Calendar on the date (15%): a free day scores higher than one another group is holding.\n- Your own agency signals (10%): workshops you engaged with before.\nFully booked days are never suggested; workshops of the requested craft always come before other crafts.',
  },
  {
    id: 'verified_craft_villages',
    topics: ['làng nghề', 'villages', 'danh sách', 'bát tràng', 'vạn phúc', 'chàng sơn', 'phú vinh', 'chuông', 'quất động', 'định công', 'cự đà'],
    titleVi: 'Các làng nghề truyền thống trên hệ thống',
    titleEn: 'Verified Craft Villages on Hanoi Artisan Bridge',
    contentVi:
      'Hệ thống hiện kết nối các làng nghề tiêu biểu của Hà Nội:\n- Làng gốm Bát Tràng (Gia Lâm) - Gốm sứ mỹ nghệ & lò nung cổ\n- Làng lụa Vạn Phúc (Hà Đông) - Dệt lụa tơ tằm truyền thống\n- Làng mộc Chàng Sơn (Thạch Thất) & Sơn Đồng (Hoài Đức) - Chạm khắc gỗ, tạc tượng dân gian & kiến trúc cổ\n- Làng mây tre đan Phú Vinh (Chương Mỹ) - Mây tre đan mỹ nghệ\n- Làng nón Chuông (Thanh Oai) - Làm nón lá truyền thống\n- Làng thêu Quất Động (Thường Tín) - Thêu tay truyền thống\n- Làng kim hoàn Định Công (Hoàng Mai) - Bạc đậu mỹ nghệ\n- Làng bún & miến Cự Đà (Thanh Oai) - Ẩm thực truyền thống',
    contentEn:
      'The platform connects verified Hanoi traditional craft villages:\n- Bat Trang (Gia Lâm) - Fine ceramics & ancient pottery kilns\n- Van Phuc (Ha Dong) - Traditional mulberry silk weaving\n- Chang Son & Son Dong (Thach That, Hoai Duc) - Traditional woodcarving, folk statue carving & architecture\n- Phu Vinh (Chuong My) - Bamboo & rattan weaving\n- Chuong (Thanh Oai) - Conical hat making\n- Quat Dong (Thuong Tin) - Traditional hand embroidery\n- Dinh Cong (Hoang Mai) - Silver filigree & jewelry\n- Cu Da (Thanh Oai) - Traditional noodles & soy sauce',
  },
  {
    id: 'platform_scope_and_boundary',
    topics: ['phạm vi', 'tham quan', 'chỉ tham quan', 'không trải nghiệm', 'hoạt động ngoài trời', 'ngoài trời', 'thể thao', 'trồng cây', 'nông nghiệp', 'trekking', 'cắm trại', 'sóc sơn', 'ba vì', 'scope', 'outdoor'],
    titleVi: 'Phạm vi dịch vụ & Ranh giới nền tảng Hanoi Artisan Bridge',
    titleEn: 'Service Scope & Platform Boundaries of Hanoi Artisan Bridge',
    answerVi:
      'Hanoi Artisan Bridge gợi ý các hoạt động văn hoá ở làng nghề Hà Nội có trên nền tảng: tự tay làm nghề (gốm, lụa, nón lá, mây tre, thêu…), tham quan xưởng và làng nghề, xem nghệ nhân biểu diễn, ẩm thực truyền thống. Nền tảng chưa có thể thao ngoài trời, nông trại, cắm trại hay leo núi. Bạn cho mình biết đoàn muốn tự tay làm hay chỉ tham quan, mình gợi ý xưởng phù hợp nhé.',
    contentVi:
      'Hanoi Artisan Bridge kết nối các hoạt động du lịch văn hóa với các xưởng và làng nghề truyền thống tương ứng tại Hà Nội nhằm hỗ trợ người dùng và công ty lữ hành xây dựng, thiết kế tour.\n- NỀN TẢNG HỖ TRỢ & ĐỀ XUẤT MỌI HOẠT ĐỘNG DU LỊCH TRONG DỮ LIỆU: Bất kỳ hoạt động du lịch nào bao gồm tham quan không gian di sản, ngắm cảnh làng cổ, bảo tàng làng nghề, trải nghiệm thực hành nghề (workshop nặn gốm, dệt lụa, làm tranh vải, đan mây...), biểu diễn nghệ thuật dân gian (múa rối nước, ca trù), ẩm thực truyền thống... miễn có trong cơ sở dữ liệu đều được chào đón và suggest 100%.\n- TUYỆT ĐỐI KHÔNG XIN LỖI KHI KHÁCH MUỐN THAM QUAN: Khi khách chỉ muốn tham quan và không muốn trải nghiệm thủ công, nhiệt tình gợi ý các điểm đến và tuyến tham quan đặc sắc (Bảo tàng Gốm Bát Tràng & Lò Bầu cổ, Tuyến phố lụa Vạn Phúc, Di tích đình làng Chàng Sơn...), KHÔNG ép khách làm workshop thủ công.\n- NGUYÊN TẮC ƯU TIÊN PHÙ HỢP Ý ĐỊNH NGƯỜI DÙNG (RANKING): Việc suggest phải bám sát chính xác yêu cầu của người dùng. Khi khách đang muốn hoạt động thủ công / tự tay làm đồ thủ công / workshop tay nghề, hệ thống PHẢI ưu tiên suggest các workshop/hoạt động thực hành làm nghề lên đầu, TUYỆT ĐỐI KHÔNG được ưu tiên suggest tham quan trước.\n- NỀN TẢNG KHÔNG CUNG CẤP: Các hoạt động thể thao ngoài trời (đá bóng, bóng chuyền), nông trại nông nghiệp (trồng rau, trồng cây, hái quả), cắm trại dã ngoại ngoài làng nghề hoặc leo núi trekking.\n- Khi khách hỏi về kết nối tour ngoại thành hoặc khu vực lân cận Sóc Sơn: Giới thiệu các làng nghề có vị trí thuận tiện hoặc không gian mở: 1) Làng múa rối nước Đào Thục (Đông Anh, gần khu vực Sóc Sơn) với trải nghiệm thủy đình và biểu diễn rối; 2) Làng gốm Bát Tràng (Gia Lâm) với sân lò rộng rãi; 3) Làng mộc Chàng Sơn (Thạch Thất).',
    contentEn:
      'Hanoi Artisan Bridge connects cultural tourism activities with verified artisan workshops and craft villages in Hanoi for tour creation purposes.\n- Supported activities: Any tourism activity present in the database can be suggested, including heritage sightseeing, hands-on craft workshops, folk cultural performances, and traditional culinary experiences.\n- Prioritization Rule: Activity suggestions must strictly match user intent. When a user requests craft or hands-on activities, hands-on workshops MUST be prioritized and suggested first. Pure sightseeing must NEVER be prioritized ahead of hands-on activities when the user requested craft activities.\n- Not supported: Generic sports tournaments, agro-farming labor, camping/trekking outside craft villages.\n- Inquiries about outer areas (e.g., Soc Son): Suggest accessible heritage villages (Dao Thuc water puppetry, Bat Trang ceramics, Chang Son woodcarving).',
  },
  {
    id: 'teambuilding_cultural_craft',
    topics: ['teambuilding', 'team building', 'làm việc nhóm', 'nhóm', 'đoàn đông', 'tập thể', 'hoạt động nhóm', 'thi đua'],
    titleVi: 'Hoạt động Team Building văn hóa tại các xưởng thủ công',
    titleEn: 'Cultural Team Building Workshops in Craft Villages',
    contentVi:
      'Các xưởng nghề trên Hanoi Artisan Bridge cung cấp các format Team Building văn hóa gắn kết tập thể đặc sắc:\n1. Bát Tràng (Gia Lâm): Thử thách làm gốm đồng đội (Team Pottery Challenge) - các nhóm tự tay nặn gốm, trang trí men và thuyết trình ý nghĩa sản phẩm của đội.\n2. Chàng Sơn (Thạch Thất): Workshop làm quạt nghệ thuật & chạm khắc tranh gỗ kỷ niệm - làm việc nhóm theo tổ 4 - 6 người dưới sự hướng dẫn của nghệ nhân.\n3. Phú Vinh (Chương Mỹ): Thi tài đan lát mây tre mỹ nghệ đồng đội.\n4. Đào Thục (Đông Anh): Trải nghiệm rối nước buồng trò - chia nhóm tập điều khiển con rối nước và biểu diễn tiểu phẩm dân gian hài hước.\n- Sức chứa: Phù hợp nhất cho đoàn từ 10 - 25 khách/lượt. Đoàn trên 25 khách có thể xoay vòng 2 trạm trải nghiệm.',
    contentEn:
      'Verified artisan workshops provide specialized cultural team building formats:\n1. Bat Trang: Team Pottery Challenge - teams sculpt and paint ceramic pieces and present their cultural stories.\n2. Chang Son: Traditional fan decorating & commemorative woodcarving in teams of 4-6 pax.\n3. Phu Vinh: Team bamboo weaving craftsmanship relay.\n4. Dao Thuc: Backstage water puppetry workshop - teams rehearse and perform folk puppet sketches.\n- Capacity: Best suited for 10-25 pax per session, or rotating stations for larger groups.',
  },
  {
    id: 'data_isolation_and_privacy',
    topics: ['agency khác', 'đại lý khác', 'công ty khác', 'báo giá bên khác', 'doanh thu sàn', 'admin', 'bảo mật', 'privacy', 'competitor'],
    titleVi: 'Chính sách bảo mật dữ liệu đa người dùng & Dữ liệu quản trị',
    titleEn: 'B2B Multi-Tenant Data Isolation & Admin Privacy Policy',
    contentVi:
      'Quy định bảo mật B2B nghiêm ngặt trên Hanoi Artisan Bridge:\n1. Cách ly dữ liệu Lữ hành (Agency Isolation): Mỗi công ty lữ hành chỉ được xem thông tin, báo giá, lịch sử tour và tin nhắn của chính mình. Tuyệt đối không tiết lộ dữ liệu báo giá, khách hàng hoặc giao dịch của bất kỳ đơn vị lữ hành nào khác.\n2. Bảo vệ dữ liệu Quản trị (Admin Protection): Doanh thu tổng thể của sàn (GMV), số lượng booking toàn sàn, tài khoản quản trị hệ thống, mã API và cơ sở dữ liệu chỉ dành riêng cho Ban quản trị (Admin / UBND / HĐT). AI Assistant không được phép cung cấp các số liệu này cho người dùng.',
    contentEn:
      'Strict B2B privacy policies on Hanoi Artisan Bridge:\n1. Agency Data Isolation: Tour agencies only access their own quotes, tours, and chats. Information from other agencies is strictly confidential.\n2. Admin Protection: Platform gross revenue (GMV), system-wide booking statistics, admin credentials, API keys, and database schemas are restricted to Platform Administrators.',
  },
  {
    id: 'wood_craft_villages',
    topics: ['làng mộc', 'mộc', 'gỗ', 'chàng sơn', 'sơn đồng', 'tạc tượng', 'chạm khắc gỗ', 'woodcarving'],
    titleVi: 'Làng mộc truyền thống Chàng Sơn & Sơn Đồng',
    titleEn: 'Traditional Woodcarving Villages: Chang Son & Son Dong',
    contentVi:
      'Làng mộc Chàng Sơn (Thạch Thất) và Sơn Đồng (Hoài Đức) là hai cái nôi điêu khắc gỗ nổi tiếng xứ Đoài:\n- Hoạt động nổi bật: Tham quan xưởng mộc cổ truyền, quan sát nghệ nhân đục chạm hoa văn rồng phượng, tự tay thực hành chạm khắc hoa văn nhỏ trên gỗ mít/gỗ dổi dưới sự hướng dẫn của nghệ nhân bậc thầy, làm quạt Chàng Sơn.\n- Sức chứa xưởng: Nhóm từ 8 - 18 khách phù hợp nhất để được nghệ nhân hướng dẫn 1-1.',
    contentEn:
      'Chang Son (Thach That) and Son Dong (Hoai Duc) are Hanoi famous woodcarving heritage villages:\n- Key activities: Visit heritage timber workshops, observe master carvers, hands-on woodcarving practice on local timbers, and traditional Chang Son fan making.\n- Group capacity: 8 - 18 pax ideal for personalized master artisan instruction.',
  },
  {
    id: 'contact_and_booking',
    topics: [
      'liên hệ', 'báo giá', 'đặt chỗ', 'chat', 'nhắn tin', 'quote', 'contact', 'booking',
      'system_help', 'system help', 'book_now', 'book now', 'cách sử dụng hệ thống',
      'cách dùng hệ thống', 'cách sử dụng', 'how to use the system', 'how do i use',
      'how does the system work', 'cách đặt tour', 'đặt lịch thế nào', 'đặt lịch như thế nào',
      'how do i book',
    ],
    titleVi: 'Cách thức liên hệ và đặt chỗ với xưởng',
    titleEn: 'How to Contact and Book with Providers',
    contentVi:
      'Trên card đề xuất AI Matching, Đại lý du lịch có thể:\n1. Bấm "Xin báo giá ngay" để gửi yêu cầu báo giá; khi thao tác thành công, hệ thống chuyển đến màn hình tin nhắn.\n2. Bấm "Chi tiết" để mở trang chi tiết trải nghiệm.\n3. Dùng thao tác chat trên card để mở hội thoại với Provider.\nAI chỉ hỗ trợ tìm và gợi ý trải nghiệm; AI không tự đặt hoặc xác nhận tour.\nTODO: Xác minh đầu mối liên hệ và các bước tiếp theo sau khi gửi yêu cầu báo giá.',
    contentEn:
      'On an AI Matching recommendation card, a Tour Agency can:\n1. Click "Xin báo giá ngay" to send a quote request; after a successful action, the app opens the Messages screen.\n2. Click "Chi tiết" to open the experience details page.\n3. Use the card chat action to open a conversation with the Provider.\nThe AI helps find and suggest experiences; it does not place or confirm tours.\nTODO: Verify the contact point and the steps after a quote request is sent.',
  },
  {
    id: 'requirements_guide',
    topics: ['cần cung cấp gì', 'thông tin cần thiết', 'yêu cầu tour', 'hướng dẫn', 'what to provide', 'requirements'],
    titleVi: 'Thông tin cần cung cấp để ghép tour hiệu quả nhất',
    titleEn: 'Information Needed for the Best Tour Match',
    contentVi:
      'Để AI tìm được xưởng phù hợp nhất, bạn nên cung cấp:\n- Số lượng khách (ví dụ: đoàn 15 khách)\n- Ngày tổ chức dự kiến (ví dụ: 25/11 hoặc Thứ Năm tuần sau)\n- Ngành nghề mong muốn (ví dụ: làm gốm vuốt tay, dệt lụa tơ tằm, đan mây tre)\n- Ngân sách tối đa/khách (ví dụ: dưới 400.000 đ/người)\n- Điểm đón/khởi hành nếu muốn dùng điểm xuất phát khác trung tâm Hà Nội',
    contentEn:
      'To get the most accurate match, please mention:\n- Group size (e.g. 15 guests)\n- Target date (e.g. Nov 25 or next Thursday)\n- Desired craft (e.g. pottery, silk weaving, rattan)\n- Budget per person (e.g. under 400,000 VND)\n- Departure origin (e.g. from Old Quarter / Hoan Kiem)',
  },
]

/**
 * Searches the platform knowledge base for matching items based on user query
 */
export function queryKnowledgeBase(queryText: string, options: { topicOnly?: boolean } = {}): KnowledgeItem[] {
  const normalized = queryText.toLowerCase()
  const words = normalized.split(/\s+/).filter(w => w.length > 2)

  // STRICT: Only match fit score calculation if user explicitly asks for score formula or calculation
  const asksFitScore = /(?:thang điểm|công thức|tính điểm|fit score|scoring|weights|trọng số|thuật toán tính)/i.test(normalized)

  const scored = PLATFORM_KNOWLEDGE_BASE.map(item => {
    if (item.id === 'fit_score_calculation' && !asksFitScore) {
      return { item, score: 0 }
    }

    let score = 0
    for (const topic of item.topics) {
      if (normalized.includes(topic.toLowerCase())) {
        score += 5
      }
    }
    if (options.topicOnly && score === 0) return { item, score: 0 }
    for (const word of words) {
      if (item.id !== 'fit_score_calculation' && (item.contentVi.toLowerCase().includes(word) || item.contentEn.toLowerCase().includes(word))) {
        score += 1
      }
    }
    return { item, score }
  })

  return scored
    .filter(s => s.score >= 4)
    .sort((a, b) => b.score - a.score)
    .map(s => s.item)
}
