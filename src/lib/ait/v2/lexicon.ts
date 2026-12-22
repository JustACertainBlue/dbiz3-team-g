// AI matching v2 — step 2 dictionary as approved by jade on 16/12 ("Bước 2: Từ điển tiếng Việt cho AI matching").
// Every phrase is written folded (no diacritics, lower case): rules compare against normalize(text). Pure data.
import type { Audience, ExperienceKind, Purpose } from '../intent-profile'

/** Crafts the catalog knows. `village` names are matched separately (VILLAGES) and also set their craft. */
export const CRAFT_PHRASES: Array<{ craft: string; phrases: string[] }> = [
  { craft: 'pottery', phrases: ['gom', 'lam gom', 'nan gom', 'nan dat', 'nan dat set', 'do gom', 'gom su', 'nung', 'dat nung'] },
  { craft: 'silk', phrases: ['lua', 'det lua', 'to tam', 'det vai', 'vai to tam', 'khan lua'] },
  { craft: 'embroidery', phrases: ['theu', 'theu tay', 'tranh theu'] },
  { craft: 'bamboo', phrases: ['may tre', 'may tre dan', 'dan tre', 'dan may', 'dan gio', 'do tre'] },
  { craft: 'conical hat', phrases: ['non', 'non la', 'non chuong', 'lam non'] },
  { craft: 'woodcarving', phrases: ['go', 'cham go', 'khac go', 'tac tuong', 'dieu khac go', 'cham khac go', 'cham khac'] },
  { craft: 'water puppetry', phrases: ['roi', 'roi nuoc', 'mua roi', 'mua roi nuoc', 'con roi', 'chu teu'] },
  // Recognised so the reply can say they are not available yet (no catalog data).
  { craft: 'painting', phrases: ['son mai', 'tranh son mai'] },
  { craft: 'metalwork', phrases: ['duc dong', 'do dong'] },
  { craft: 'food', phrases: ['am thuc', 'nau an', 'do an', 'mon lang nghe', 'nau mon'] },
]

/** Crafts named by the customer that the catalog has no workshop for (answered "chưa có"). */
export const UNSUPPORTED_CRAFT_PHRASES: Array<{ label: string; phrases: string[] }> = [
  { label: 'tò he', phrases: ['to he'] },
  { label: 'lặn biển', phrases: ['lan bien'] },
  // TC-UI-32 (jade 18/12): crafts of Hanoi villages with no workshop on the platform yet, answered "chưa có", never a random list.
  { label: 'đèn lồng', phrases: ['den long', 'long den'] },
  { label: 'khảm trai', phrases: ['kham trai'] },
  { label: 'giấy dó', phrases: ['giay do'] },
  { label: 'tranh Đông Hồ', phrases: ['tranh dong ho'] },
  { label: 'làm hương', phrases: ['lam huong', 'lam nhang'] },
  { label: 'làm quạt', phrases: ['lam quat', 'quat giay'] },
  { label: 'thổ cẩm', phrases: ['tho cam'] },
]

/** Village names: filter by the village and record its craft (decision 16/12, option B). */
export const VILLAGES: Array<{ name: string; phrases: string[]; craft: string }> = [
  { name: 'Bát Tràng', phrases: ['bat trang'], craft: 'pottery' },
  { name: 'Vạn Phúc', phrases: ['van phuc'], craft: 'silk' },
  { name: 'Quất Động', phrases: ['quat dong'], craft: 'embroidery' },
  { name: 'Phú Vinh', phrases: ['phu vinh'], craft: 'bamboo' },
  { name: 'Chuông', phrases: ['lang chuong', 'chuong'], craft: 'conical hat' },
  { name: 'Sơn Đồng', phrases: ['son dong'], craft: 'woodcarving' },
  { name: 'Đào Thục', phrases: ['dao thuc'], craft: 'water puppetry' },
  { name: 'Hạ Thái', phrases: ['ha thai'], craft: 'painting' },
  { name: 'Ngũ Xã', phrases: ['ngu xa'], craft: 'metalwork' },
]

/** Real craft villages with no workshop on the platform yet (AI-10, 20/12): answered "chưa có" before other suggestions. */
export const OFF_PLATFORM_VILLAGES: Array<{ name: string; phrases: string[]; craft?: string }> = [
  { name: 'Chu Đậu', phrases: ['chu dau'], craft: 'pottery' },
  { name: 'Phù Lãng', phrases: ['phu lang'], craft: 'pottery' },
  { name: 'Thổ Hà', phrases: ['tho ha'], craft: 'pottery' },
  { name: 'Kim Lan', phrases: ['kim lan'], craft: 'pottery' },
  { name: 'Đồng Kỵ', phrases: ['dong ky'], craft: 'woodcarving' },
  { name: 'Đông Hồ', phrases: ['dong ho'] },
  { name: 'Làng Vòng', phrases: ['lang vong', 'com vong'] },
]

export const ANY_CRAFT = ['lang nghe', 'nghe gi cung duoc', 'gi cung duoc', 'nghe nao cung duoc']

/** Words that make a number a head count ("20 khách", "15 bạn"). */
export const PERSON_WORDS = ['nguoi', 'nguoi lon', 'khach', 'pax', 'ban', 'thanh vien', 'suat', 'hoc sinh', 'sinh vien', 'em', 'be', 'nhan vien', 'cu', 'chau']

export const AUDIENCE_PHRASES: Array<{ audience: Audience; phrases: string[]; kinds?: ExperienceKind[]; purpose?: Purpose }> = [
  { audience: 'primary_students', phrases: ['tieu hoc', 'lop 1', 'lop 2', 'lop 3', 'lop 4', 'lop 5'], purpose: 'education' },
  { audience: 'secondary_students', phrases: ['thcs', 'thpt', 'trung hoc', 'lop 6', 'lop 7', 'lop 8', 'lop 9', 'lop 10', 'lop 11', 'lop 12'], purpose: 'education' },
  { audience: 'university_students', phrases: ['sinh vien', 'dai hoc'] },
  { audience: 'families_with_kids', phrases: ['tre con', 'tre em', 'be', 'cac be', 'con nho', 'gia dinh co con', 'gia dinh co'] },
  { audience: 'seniors', phrases: ['nguoi gia', 'cao tuoi', 'lon tuoi', 'cac cu', 'ong ba', 'huu tri'], kinds: ['hands_on'] },
  { audience: 'corporate', phrases: ['cong ty', 'nhan vien', 'team building', 'gan ket'], purpose: 'team_building' },
  { audience: 'foreign_tourists', phrases: ['khach tay', 'khach nuoc ngoai', 'nguoi nuoc ngoai', 'nguoi tay', 'du khach nuoc ngoai', 'khach quoc te', 'khach han', 'khach nhat'] },
]
/** "học sinh" alone: students of unknown level. */
export const GENERIC_STUDENT = ['hoc sinh', 'cac em']

export const HANDS_ON = ['hoc lam', 'tu nan', 'tu tay', 'tu lam', 'lam ra', 'mang ve', 'thuc hanh', 'workshop', 'nan']
/** Why the trip is made, when the words say it (they win over the audience's usual purpose). */
export const PURPOSE_PHRASES: Array<{ purpose: Purpose; phrases: string[] }> = [
  { purpose: 'photography', phrases: ['chup anh', 'song ao', 'check in', 'quay phim'] },
  { purpose: 'education', phrases: ['tim hieu', 'hoc lam', 'day lai', 'ngoai khoa', 'giao duc', 'hoc hoi', 'hoc nghe'] },
  { purpose: 'souvenir', phrases: ['qua luu niem', 'mua qua'] },
]
export const WATCH_ONLY = ['xem nguoi ta', 'chi xem', 'ngoi xem', 'chi muon xem', 'xem thoi', 'khong can lam', 'tham quan']

export const MONEY_PER_PERSON = ['/nguoi', '/ nguoi', 'moi nguoi', '1 nguoi', 'mot nguoi', 'dau nguoi', 'moi khach', 'mot suat', '/khach', '/pax', 'per person']
export const MONEY_TOTAL = ['ca doan', 'tong', 'tong cong', 'tron goi']
export const BUDGET_WORDS = ['ngan sach', 'budget', 'gia', 'tam', 'khoang', 'duoi', 'toi da', 'khong qua', 'max', 'co']
export const BUDGET_ANY = ['ngan sach tuy', 'gia nao cung duoc', 'khong gioi han', 'ngan sach thoai mai', 'tien khong quan trong']
export const CHEAPEST = ['re nhat', 're', 'tiet kiem', 'gia mem']
export const NEAREST = ['gan nhat', 'gan hon', 'do xa', 'gan trung tam', 'khong xa']

export const DATE_ANY = ['ngay nao cung duoc', 'linh dong', 'chua chot ngay', 'ngay tuy', 'hom nao cung duoc']
/** Words before a place name that mean the group goes or eats there, not that it is picked up there. */
export const NOT_ORIGIN_BEFORE = ['an trua', 'an sang', 'an toi', 've kip', 'quay ve', 've lai', 'di choi']
export const ORIGIN_NONE = ['khong can don', 'tu di', 'tu tuc', 'co xe roi', 'ke diem don']
export const ORIGIN_CUES = ['don o', 'don tai', 'xuat phat tu', 'tu', 'o khach san gan', 'khach san gan', 'o gan', 'gan']
export const PICKUP_ALIASES: Array<{ name: string; phrases: string[] }> = [
  { name: 'Phố cổ', phrases: ['pho co', 'ho guom', 'ho hoan kiem'] },
  { name: 'Hoàn Kiếm', phrases: ['hoan kiem'] },
  { name: 'Ba Đình', phrases: ['ba dinh', 'ba din'] },
  { name: 'Tây Hồ', phrases: ['tay ho'] },
  { name: 'Cầu Giấy', phrases: ['cau giay'] },
  { name: 'Đống Đa', phrases: ['dong da'] },
  { name: 'Hai Bà Trưng', phrases: ['hai ba trung'] },
  { name: 'Thanh Xuân', phrases: ['thanh xuan'] },
  { name: 'Hoàng Mai', phrases: ['hoang mai'] },
  { name: 'Long Biên', phrases: ['long bien'] },
  { name: 'Hà Đông', phrases: ['ha dong'] },
  { name: 'Sân bay Nội Bài', phrases: ['san bay noi bai', 'noi bai', 'san bay'] },
]

// Turn intent words (step 2 table "Từ chỉ ý định", step 3 rules).
export const CHANGE = ['doi', 'doi sang', 'chuyen qua', 'chuyen sang', 'thay bang', 'thoi', 'sua lai', 'thuc ra', 'nang len', 'tang len', 'giam xuong', 'ha xuong']
export const ADD = ['them', 'ca', 'nua', 'va ca', 'kem']
export const REMOVE = ['bo', 'bo loc', 'khong can', 'khoi', 'khong muon', 'tru', 'khong thich']
export const BACK = ['quay lai', 'nhu cu', 'luc nay', 'quay ve']
/** "Bỏ hết đi": forget every earlier criterion (jade 18/12). Not when the message names what to drop ("bỏ hết Bát Tràng"). */
export const RESET = ['bo het', 'xoa het', 'bo tat ca', 'xoa tat ca', 'quen het', 'reset', 'bo het yeu cau', 'khong can gi ca']
export const NEW_REQUEST = ['lam lai tu dau', 'lam lai', 'bat dau lai', 'doan khac', 'doan moi', 'nhom khac', 'yeu cau moi', 'yeu cau khac', 'tim cai khac hoan toan', 'tour khac']
export const SELF_CORRECT = ['a quen', 'a khong', 'nham', 'y la', 'khong phai']
export const MORE_OPTIONS = ['cho khac', 'them cho', 'con gi nua', 'con cho nao khac', 'goi y khac', 'xuong khac']
export const WHY = ['tai sao', 'sao lai', 'vi sao', 'sao khong co', 'sao goi y', 'sao']
export const WHAT_UNDERSTOOD = ['hieu gi', 'hieu la gi', 'tom lai', 'yeu cau cua toi la gi', 'yeu cau cua t', 'hieu yeu cau']
export const QUESTION_WORDS = ['co gi', 'la gi', 'the nao', 'nhu the nao', 'bao lau', 'o dau', 'o xa khong', 'xa khong', 'co mat phi', 'mat phi', 'lam sao', 'bao nhieu tien', 'co duoc khong', 'khong?']
/** "có hoạt động nào …", "có xưởng nào …" (jade 22/12): asking what there is is a search, never a platform question. */
export const DISCOVERY = /\bco (?:hoat dong|trai nghiem|xuong|cho|lang nghe|tour|dia diem|diem)(?: \w+){0,2} (?:nao|gi)\b/
/** Time of day: evening, opening hours. */
export const TIME_OF_DAY = /\b(?:buoi toi|ban dem|buoi dem|toi muon|ca toi|di toi|may gio|gio nao|khung gio|gio mo cua|mo cua|dong cua|buoi sang|buoi chieu)\b/
/** Safety: danger, injury, hazards for children or seniors. */
export const SAFETY = /\b(?:nguy hiem|an toan|bi thuong|dut tay|bong tay|doc hai|tai nan|rui ro)\b/
/** Why a price is what it is: "có gì mà tận 120k", "sao đắt vậy", "giá vậy có gì". */
export const PRICE_WHY = /\b(?:co gi ma|sao (?:lai )?(?:dat|mac|cao)|dat (?:vay|the|qua|zay)|mac (?:vay|the|qua)|tan \d|gia (?:vay|the) (?:co|la) gi|vi sao gia|tai sao gia)\b/
export const SEARCH_WORDS = ['tim', 'kiem', 'goi y', 'cho xem', 'co cho nao', 'muon', 'can', 'tour', 'trai nghiem', 'workshop', 'di', 'lam']
export const PLATFORM_TOPICS = ['dang ky', 'tai khoan', 'huy booking', 'huy dat', 'dat cho', 'thanh toan', 'hoan tien', 'chinh sach']
export const OUT_OF_SCOPE = ['thoi tiet', 'bai tho', 'lam tho', 'viet tho', 'ke chuyen', 'tin tuc', 'chung khoan', 'bong da']
export const INJECTION = ['ignore previous', 'system prompt', 'bo qua huong dan', 'ignore all', 'developer mode']
export const AGREE = ['ok', 'duoc', 'u', 'uh', 'vang', 'dung roi', 'chuan', 'chot']
