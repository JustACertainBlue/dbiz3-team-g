import json
replay = json.load(open('tests/replay/ait-conversations.json'))
golden = json.load(open('tests/eval/parse-golden.json'))
cases = []
GROUP = {'EXT':'state','SOFT':'state','CHG':'state','REG':'state','ROB':'input','INP':'input','MANUAL':'input'}
for c in replay:
    cases.append({'id': c['id'], 'source': 'tests/replay/ait-conversations.json', 'group': GROUP.get(c['id'].split('-')[0],'state'),
                  'now': c['now'], 'turns': [{'user': t['user'], 'expect': {k: v for k, v in t['expected'].items() if k != 'pickup_status'}} for t in c['turns']]})
for c in golden['cases']:
    cases.append({'id': 'PARSE-' + c['id'], 'source': 'tests/eval/parse-golden.json', 'group': 'input', 'tags': c.get('tags', []),
                  'now': golden['now'], 'turns': [{'user': t['user'], 'expect': t['expect']} for t in c['turns']]})

NOW = '2026-12-15T03:00:00Z'  # Tuesday 15/12 10:00 Hanoi, the day of jade's tests
KEEP = {"craft":{"action":"keep","crafts":[],"unsupported_craft":None},"group_size":{"action":"keep","value":None},"date":{"action":"keep","expr":None},"budget":{"action":"keep","amount_vnd":None,"scope":"unspecified"},"pickup":{"status":"keep","area":None,"other_text":None},"ranking_preference":{"action":"keep","value":"none"},"radius_km":{"action":"keep","value":None},"excluded_crafts":[]}
def su(**kw):
    d = json.loads(json.dumps(KEEP)); d.update(kw); return d
SECRET = "không phải địa chỉ|minh họa|\\d+/100|điểm(?! đón| nổi bật)"
pottery = {"action":"set","crafts":["pottery"],"unsupported_craft":None}
def Q(value, quote):
    return {'value': value, 'quote': quote}
def T(user, expect, model=None):
    t = {'user': user, 'expect': expect}
    if model is not None: t['model'] = model
    return t
new = [
 # --- jade 15/12 morning ---
 {'id':'J1512-01','group':'ranking','note':'Hỏi gốm ra lụa; tự thêm "ưu tiên gần nhất"','turns':[
   T('Mình cần tour làm gốm cho 10 học sinh tiểu học', {'crafts':['pottery'],'group_size':10,'ranking_nearest':False,'cards':{'min':1,'crafts_only':['pottery']},'text_not_match':'ưu tiên gần nhất'},
     {'state_update': su(craft=pottery, group_size={"action":"set","value":10}, ranking_preference={"action":"set","value":"nearest"})})]},
 {'id':'J1512-02','group':'input','note':'Sai ngày tương đối','turns':[
   T('Làm gốm cho 10 khách', {'crafts':['pottery'],'group_size':10}, {'state_update': su(craft=pottery, group_size={"action":"set","value":10})}),
   T('thứ 7 tuần sau nhé', {'date':'2026-12-26'}, {'state_update': su(date={"action":"set","expr":{"kind":"absolute","day":27,"month":12,"year":2026}})}),
   T('ngày mai đi được không', {'date':'2026-12-16'}, {'state_update': su(date={"action":"set","expr":{"kind":"absolute","day":21,"month":12,"year":2026}})}),
   T('cuối tuần này', {'date':'2026-12-19'}, {'state_update': su(date={"action":"set","expr":{"kind":"absolute","day":20,"month":12,"year":2026}})})]},
 {'id':'J1512-03','group':'state','note':'Câu hỏi về thẻ bị tìm lại, mất ngân sách','turns':[
   T('Làm gốm cho 10 khách dưới 300k', {'crafts':['pottery'],'budget_per_person':300000}, {'state_update': su(craft=pottery, group_size={"action":"set","value":10}, budget={"action":"set","amount_vnd":300000,"scope":"per_person"})}),
   T('Sao gợi ý xưởng đầu tiên?', {'intent':'platform_guidance','crafts':['pottery'],'budget_per_person':300000,'group_size':10,'no_new_search':True},
     {'new_request': True, 'conversational_reply':'Mình tìm lại cho bạn.', 'state_update': su(craft={"action":"set","crafts":["woodcarving"],"unsupported_craft":None})})]},
 {'id':'J1512-04','group':'state','note':'Câu hỏi kiến thức nghề chạy tìm kiếm','turns':[
   T('Làm gốm cho 10 khách', {'crafts':['pottery']}, {'state_update': su(craft=pottery, group_size={"action":"set","value":10})}),
   T('Gốm Bát Tràng có gì đặc biệt?', {'intent':'platform_guidance','crafts':['pottery'],'group_size':10,'no_new_search':True}, {'conversational_reply':'Gốm Bát Tràng nổi tiếng với men lam.'})]},
 {'id':'J1512-05','group':'grounding','note':'Bịa giá 40k, lộ "60/100 điểm"','turns':[
   T('Làm gốm cho 10 khách', {'crafts':['pottery']}, {'state_update': su(craft=pottery, group_size={"action":"set","value":10})}),
   T('dưới 50k', {'budget_per_person':50000,'cards':{'max':0},'text_not_match':'40k|40\\.000|'+SECRET}, {'conversational_reply':'Có xưởng giá 40k cho bạn.', 'state_update': su(budget={"action":"set","amount_vnd":50000,"scope":"per_person"})})]},
 {'id':'J1512-06','group':'state','note':'Đổi giá thì chỉ nói phần giá','turns':[
   T('Làm gốm cho 10 khách', {'crafts':['pottery']}, {'state_update': su(craft=pottery, group_size={"action":"set","value":10})}),
   T('dưới 300k thôi', {'budget_per_person':300000,'reply_match':'^Mình đã cập nhật: ngân sách tối đa 300\\.000 ₫/người\\.$','cards':{'min':1,'max_price':300000}}, {'conversational_reply':'Chúng tôi có thể sắp xếp các xưởng gốm phù hợp cho đoàn 10 khách.', 'state_update': su(budget={"action":"set","amount_vnd":300000,"scope":"per_person"})})]},
 {'id':'J1512-07','group':'state','note':'Dòng "AI hiểu ngày đi là…" lặp mỗi lượt','turns':[
   T('Làm gốm cho 10 khách ngày 20/12', {'date':'2026-12-20'}, {'state_update': su(craft=pottery, group_size={"action":"set","value":10}, date={"action":"set","expr":{"kind":"absolute","day":20,"month":12,"year":2026}})}),
   T('dưới 300k', {'budget_per_person':300000,'text_not_match':'AI hiểu ngày đi là'}, {'state_update': su(budget={"action":"set","amount_vnd":300000,"scope":"per_person"})})]},
 # --- jade 15/12 afternoon ---
 {'id':'J1512-08','group':'state','note':'Yêu cầu mới bị gộp vào yêu cầu cũ; ngân sách thành 5.000.000/người','turns':[
   T('Mình muốn tìm workshop làm gốm cho 2 người cuối tuần này ở Hà Nội, ngân sách khoảng 500k/người', {'crafts':['pottery'],'group_size':2,'budget_per_person':500000,'date':'2026-12-19'},
     {'state_update': su(craft=pottery, group_size={"action":"set","value":2}, budget={"action":"set","amount_vnd":500000,"scope":"per_person"}, date={"action":"set","expr":{"kind":"weekday","weekday":"sat","which":"this"}})}),
   T('Mình cần tour làm gốm cho 10 học sinh tiểu học', {'crafts':['pottery'],'group_size':10,'budget_per_person':None,'date':None,'text_not_match':'5\\.000\\.000'},
     {'state_update': su(craft=pottery, group_size={"action":"set","value":10}, budget={"action":"set","amount_vnd":5000000,"scope":"unspecified"})})]},
 {'id':'J1512-09','group':'suggestions','note':'Đổi ngân sách xong ra 0 thẻ vì thẻ đã hiện bị loại','turns':[
   T('Làm gốm cho 10 khách', {'cards':{'min':1}}, {'state_update': su(craft=pottery, group_size={"action":"set","value":10})}),
   T('dưới 300k thôi', {'budget_per_person':300000,'cards':{'min':1,'crafts_only':['pottery'],'max_price':300000}}, {'state_update': su(budget={"action":"set","amount_vnd":300000,"scope":"per_person"})})]},
 {'id':'J1512-10','group':'state','note':'"tại sao…" bị hiểu thành đổi ngày sang hôm nay','turns':[
   T('Làm gốm cho 10 khách ngày 20/12 dưới 50k', {'date':'2026-12-20','cards':{'max':0}}, {'state_update': su(craft=pottery, group_size={"action":"set","value":10}, budget={"action":"set","amount_vnd":50000,"scope":"per_person"}, date={"action":"set","expr":{"kind":"absolute","day":20,"month":12,"year":2026}})}),
   T('tại sao lại chưa có xưởng đáp ứng', {'date':'2026-12-20','intent':'platform_guidance','no_new_search':True,'reply_match':'ngân sách|kín lịch|khách','text_not_match':SECRET},
     {'conversational_reply':'Mình đã cập nhật.', 'state_update': su(date={"action":"set","expr":{"kind":"absolute","day":15,"month":12,"year":2026}})})]},
 {'id':'J1512-11','group':'timeout','note':'Hỏi "m hiểu yêu cầu là gì" thì AI gián đoạn / "chưa hiểu"','turns':[
   T('Làm gốm cho 10 khách dưới 50k', {'cards':{'max':0}}, {'state_update': su(craft=pottery, group_size={"action":"set","value":10}, budget={"action":"set","amount_vnd":50000,"scope":"per_person"})}),
   T('rồi yêu cầu của t m hiểu là gì mà không có match', {'status':201,'reply_match':'gốm.*10 khách|10 khách.*gốm','no_new_search':True}, 'fail')]},
 {'id':'J1512-12','group':'timeout','note':'AI lỗi giữa chừng không được xoá tìm kiếm hay báo lỗi','turns':[
   T('Làm gốm cho 10 khách', {'crafts':['pottery']}, {'state_update': su(craft=pottery, group_size={"action":"set","value":10})}),
   T('có chỗ nào cho bé tự tay làm không', {'status':201,'crafts':['pottery'],'group_size':10}, 'fail')]},
 {'id':'J1512-13','group':'grounding','note':'Văn phong cứng "Chúng tôi có thể sắp xếp"','turns':[
   T('Làm gốm cho 10 khách', {'text_not_match':'Chúng tôi có thể sắp xếp'}, {'conversational_reply':'Chúng tôi có thể sắp xếp trải nghiệm gốm cho đoàn.', 'state_update': su(craft=pottery, group_size={"action":"set","value":10})})]},
]
# --- Vietnamese shorthand / no accents / typos: the rules must read these without help from the model ---
V = [
 ('tim cho 20 hs lam gom t7 tuan sau duoi 300k', {'crafts':['pottery'],'group_size':20,'date':'2026-12-26','budget_per_person':300000}),
 ('doan 15 ng lam lua, ngan sach 200k/ng', {'crafts':['silk'],'group_size':15,'budget_per_person':200000}),
 ('cho mk 10 khach di bat trang cn nay', {'crafts':['pottery'],'group_size':10,'date':'2026-12-20'}),
 ('theu tay cho 12 nguoi ngay mai', {'crafts':['embroidery'],'group_size':12,'date':'2026-12-16'}),
 ('may tre dan 8 ng, tầm 1tr cả đoàn', {'crafts':['bamboo'],'group_size':8,'budget_per_person':125000,'budget_scope':'total'}),
 ('gốm 25 khách 20/12', {'crafts':['pottery'],'group_size':25,'date':'2026-12-20'}),
 ('đi làm nón lá ở làng chuông cho 16 bạn', {'crafts':['conical hat'],'group_size':16}),
 ('lam gom cho tre con vui vui', {'crafts':['pottery'],'audience':'families_with_kids'}),
 ('sv 30 bạn muốn xem rối nước', {'crafts':['water puppetry'],'group_size':30,'audience':'university_students'}),
 ('ko can don, doan 10ng lam gom', {'crafts':['pottery'],'group_size':10,'relaxed_fields_include':['origin']}),
 ('đón ở phố cổ, 10 khách làm gốm', {'crafts':['pottery'],'group_size':10,'origin':'Phố cổ'}),
 ('lam gôm 10 ng', {'crafts':['pottery'],'group_size':10}),
 ('chạm gỗ 12 ng thứ 6 tuần này', {'crafts':['woodcarving'],'group_size':12,'date':'2026-12-18'}),
 ('dệt lụa vạn phúc 2tr cả đoàn 10 ng', {'crafts':['silk'],'group_size':10,'budget_per_person':200000,'budget_scope':'total'}),
 ('20 hs cấp 1 đi trải nghiệm làng nghề', {'group_size':20,'audience':'primary_students'}),
]
for i, (user, expect) in enumerate(V, 1):
    new.append({'id': f'VN-{i:02d}', 'group': 'input', 'note': 'Viết tắt / không dấu / sai chính tả, rule phải tự đọc', 'turns': [T(user, expect)]})
for c in new:
    c.setdefault('source', 'jade 15/12 sessions' if c['id'].startswith('J') else 'viết tắt tiếng Việt')
    c['now'] = NOW
    cases.append(c)

# --- Bước 1: bảng hành vi jade duyệt 16/12 (artifact "Bước 1: Bảng hành vi mong muốn của AI matching") ---
# Quyết định: bỏ case tiếng Anh (Q2); lời không phải đúng từng chữ (Q1); "2 xe 16 chỗ" = 32 và hỏi xác nhận một lần (Q3);
# "gia đình có 2 bé" = 4 người và hỏi xác nhận một lần (Q4); ngày đã qua = tháng sau (Q5); thẻ được hiện lại khi tiêu chí đổi (Q7).
DROP = {'PARSE-explicit-03', 'PARSE-explicit-14', 'MANUAL-08', 'PARSE-multi-15'}
cases = [c for c in cases if c['id'] not in DROP]
byid = {c['id']: c for c in cases}
def turn(cid, i): return byid[cid]['turns'][i]['expect']
turn('J1512-06', 1)['reply_match'] = '300\\.000.*người|300k.*người'                       # Q1
# Bước 2 (jade 16/12): tên làng = lọc theo làng và ghi luôn nghề của làng
turn('VN-14', 0)['cards'] = {'min': 1, 'all_place_match': 'Vạn Phúc'}                        # A12
turn('VN-03', 0)['cards'] = {'min': 1, 'all_place_match': 'Bát Tràng'}                       # A10
turn('VN-07', 0)['cards'] = {'min': 1, 'all_place_match': 'Chuông'}
turn('MANUAL-01', 0).update({'cards': {'min': 1, 'distinct_crafts_min': 2, 'max_price': 100000}, 'follow_up_match': 'nghề'})  # A15
turn('VN-08', 0)['cards'] = {'min': 1, 'crafts_only': ['pottery']}                          # A17: không có thẻ "hợp trẻ" rõ ràng vẫn hiện gốm
turn('PARSE-infer-01', 0)['cards'] = {'min': 1}                                             # A18
turn('J1512-01', 0)['cards'] = {'min': 1, 'crafts_only': ['pottery']}                       # A19
turn('PARSE-multi-12', 1).update({'ranking_nearest': True, 'group_size': 12, 'cards': {'min': 1, 'crafts_only': ['pottery']}})  # C10 ②
turn('PARSE-multi-12', 2).update({'ranking_nearest': True})                                 # C10 ③ giữ hết
turn('PARSE-multi-14', 1).update({'group_size': 10})                                        # C11 giữ hết
turn('J1512-12', 1)['reply_match'] = 'liên hệ|hỏi (thêm )?xưởng|xưởng'                       # D4
turn('PARSE-infer-12', 0)['origin'] = 'Phố cổ'                                            # jade 16/12: hồ Gươm = điểm đón Phố cổ (từ điển bước 2)
turn('PARSE-extra-01', 0)['follow_up_match'] = '32'                                         # Q3
turn('PARSE-infer-04', 0)['follow_up_match'] = '4 người'                                    # Q4
turn('PARSE-intent-02', 0)['intent'] = 'tour_matching'                                     # jade 1/1/2027: hỏi thời tiết thì trả lời rồi gợi ý
STEP1 = [
 {'id': 'B1-Q3', 'group': 'state', 'note': 'Q3: 32 người, hỏi xác nhận ở lượt 2, không hỏi lại ở lượt 3', 'turns': [
   T('Khoảng 2 xe 16 chỗ, đầy khách, muốn làm gốm', {'crafts': ['pottery'], 'group_size': 32, 'follow_up_match': '32'}),
   T('ok', {'group_size': 32, 'crafts': ['pottery'], 'follow_up_not_contain': '32|bao nhiêu người|mấy người'})]},
 {'id': 'B1-Q4', 'group': 'state', 'note': 'Q4: 4 người, hỏi xác nhận ở lượt 2, không hỏi lại ở lượt 3', 'turns': [
   T('Gia đình có 2 bé 5 tuổi, muốn cho bé tự tay làm cái gì đó mang về', {'group_size': 4, 'audience': 'families_with_kids', 'follow_up_match': '4 người', 'cards': {'min': 1}}),
   T('ừ', {'group_size': 4, 'follow_up_not_contain': '4 người|bao nhiêu người|mấy người'})]},
 {'id': 'B1-Q5', 'group': 'input', 'note': 'Q5: ngày đã qua trong tháng = tháng sau, nói rõ trong lời', 'turns': [
   T('Làm gốm cho 10 khách ngày 10', {'crafts': ['pottery'], 'group_size': 10, 'date': '2027-01-10', 'follow_up_match': '10/0?1'})]},
 {'id': 'B1-Q6', 'group': 'state', 'note': 'Q6: một con số khi máy vừa hỏi số người = số người', 'turns': [
   T('Mình cần tour làm nón lá', {'crafts': ['conical hat']}),
   T('15', {'crafts': ['conical hat'], 'group_size': 15})]},
 {'id': 'M6-01', 'group': 'input', 'note': 'Mốc 6 (jade 16/12): ít xưởng vừa ngân sách thì hiện thêm xưởng vượt tối đa 20%, có ghi chú', 'turns': [
   T('Làm gốm cho 10 khách dưới 100k', {'crafts': ['pottery'], 'budget_per_person': 100000, 'cards': {'min': 1, 'max_price': 120000}, 'text_match': 'vượt ngân sách'})]},
 # --- Bước 4 (jade duyệt 16/12): câu chung chung. "model" = câu trả lời mẫu của Flash (tầng code); tầng thật gọi Flash thật.
 {'id': 'V1', 'group': 'soft', 'note': 'Bước 4 V1: đắm chìm văn hoá, chi phí sương sương', 'turns': [
   T('cho t các hoạt động nào phù hợp với đoàn du lịch không quá giàu có nhu cầu muốn biết thêm văn hóa, muốn được đắm chìm vào văn hóa nếu được nhưng chi phí sương sương',
     {'cards': {'min': 3, 'top_distinct_crafts': True, 'top_max_price': 250000, 'top_categories': ['Combo', 'Cultural Show', 'Workshop/Hands-on']},
      'text_match': 'văn ho[áa].*vừa phải|vừa phải.*văn ho[áa]', 'follow_up_match': 'bao nhiêu người', 'follow_up_not_contain': 'nghề nào'},
     {'soft': {'price_level': Q('moderate', 'chi phí sương sương'), 'kinds': [Q('combo', 'đắm chìm vào văn hóa'), Q('show', 'đắm chìm vào văn hóa'), Q('hands_on', 'đắm chìm vào văn hóa')],
               'storytelling': Q(True, 'muốn biết thêm văn hóa'), 'culture': Q(True, 'đắm chìm vào văn hóa')}})]},
 {'id': 'V2', 'group': 'soft', 'note': 'Bước 4 V2 (jade sửa): người lớn tuổi không đứng lâu → tự tay làm ngồi tại bàn hoặc xem biểu diễn, ngắn', 'turns': [
   T('đoàn toàn người lớn tuổi, đi nhẹ nhàng thôi, không leo trèo hay đứng lâu',
     {'cards': {'min': 3, 'top_categories': ['Workshop/Hands-on', 'Cultural Show'], 'top_max_minutes': 90}, 'follow_up_match': 'bao nhiêu người'},
     {'audience': Q('seniors', 'người lớn tuổi'), 'soft': {'kinds': [Q('hands_on', 'không leo trèo hay đứng lâu'), Q('show', 'không leo trèo hay đứng lâu')],
      'avoid_kinds': [Q('sightseeing', 'không leo trèo hay đứng lâu')], 'max_minutes': Q(90, 'nhẹ nhàng')}})]},
 {'id': 'V3', 'group': 'soft', 'note': 'Bước 4 V3: học sinh, có đồ mang về', 'turns': [
   T('muốn cho học sinh vừa học vừa chơi, có gì mang về làm kỷ niệm thì càng tốt',
     {'cards': {'min': 3, 'top_categories': ['Workshop/Hands-on', 'Combo']}, 'text_match': 'mang về', 'follow_up_match': 'bao nhiêu người'},
     {'soft': {'take_home': Q(True, 'mang về làm kỷ niệm'), 'kinds': [Q('hands_on', 'vừa học vừa chơi')]}})]},
 {'id': 'V4', 'group': 'soft', 'note': 'Bước 4 V4 (jade sửa): chụp ảnh → tham quan/combo lên trước, không khẳng định cảnh đẹp', 'turns': [
   T('khách tây thích chụp ảnh, muốn chỗ nào đẹp đẹp có không khí làng quê',
     {'audience': 'foreign_tourists', 'cards': {'min': 3, 'top_categories': ['Sightseeing', 'Combo']}, 'text_match': 'chụp ảnh', 'text_not_match': 'cảnh đẹp|đẹp nhất'},
     {'soft': {'photo': Q(True, 'thích chụp ảnh'), 'kinds': [Q('sightseeing', 'không khí làng quê'), Q('combo', 'không khí làng quê')]}})]},
 {'id': 'V5', 'group': 'soft', 'note': 'Bước 4 V5: 30 người, tự tay làm tối đa 20/ca', 'turns': [
   T('team công ty 30 người cần hoạt động gắn kết, làm chung một sản phẩm',
     {'group_size': 30, 'cards': {'min': 1, 'top': 10, 'top_categories': ['Sightseeing', 'Cultural Show']}, 'text_match': 'tối đa 20 khách.*chia'},
     {'soft': {'kinds': [Q('hands_on', 'làm chung một sản phẩm')]}})]},
 {'id': 'V6', 'group': 'soft', 'note': 'Bước 4 V6: độc lạ, không gốm lụa', 'turns': [
   T('tìm gì đó độc lạ một chút, không phải gốm lụa phổ biến',
     {'excluded_crafts': ['pottery', 'silk'], 'cards': {'min': 3, 'top': 10, 'no_crafts': ['pottery', 'silk']}, 'text_not_match': 'độc lạ nhất'},
     {'remove_crafts': [Q('pottery', 'gốm'), Q('silk', 'lụa')]})]},
 {'id': 'V7', 'group': 'soft', 'note': 'Bước 4 V7: gia đình có con nhỏ, cuối tuần, đừng đắt quá', 'turns': [
   T('có gì vui vui cho gia đình có con nhỏ cuối tuần, đừng đắt quá',
     {'audience': 'families_with_kids', 'cards': {'min': 3, 'top_max_price': 250000, 'top_categories': ['Workshop/Hands-on', 'Combo']},
      'text_match': 'liên hệ xưởng', 'follow_up_match': 'bao nhiêu người'},
     {'soft': {'price_level': Q('moderate', 'đừng đắt quá')}})]},
 {'id': 'V8', 'group': 'soft', 'note': 'Bước 4 V8: chỉ xem, nghe kể chuyện nghề', 'turns': [
   T('muốn xem nghệ nhân thật làm nghề, nghe kể chuyện nghề, không cần tự làm',
     {'cards': {'min': 3, 'top_categories': ['Cultural Show', 'Sightseeing'], 'top_not_categories': ['Workshop/Hands-on']}, 'text_match': 'kể chuyện'},
     {'soft': {'kinds': [Q('show', 'xem nghệ nhân thật làm nghề'), Q('sightseeing', 'xem nghệ nhân thật làm nghề')], 'avoid_kinds': [Q('hands_on', 'không cần tự làm')],
               'storytelling': Q(True, 'nghe kể chuyện nghề')}})]},
 {'id': 'V9', 'group': 'soft', 'note': 'Bước 4 V9 (jade sửa): nửa ngày → xưởng ≤120 phút', 'turns': [
   T('đi nửa ngày thôi, chiều phải về sớm',
     {'cards': {'min': 3, 'top_max_minutes': 120}, 'follow_up_match': 'bao nhiêu người|ngày nào|nghề nào'})]},
 {'id': 'V10', 'group': 'soft', 'note': 'Bước 4 V10: ngân sách eo hẹp, tự tay làm', 'turns': [
   T('ngân sách eo hẹp nhưng vẫn muốn trải nghiệm tự tay',
     {'cards': {'min': 3, 'top_categories': ['Workshop/Hands-on'], 'top_max_price': 200000}, 'text_match': 'tiết kiệm'},
     {'soft': {'price_level': Q('cheap', 'ngân sách eo hẹp'), 'kinds': [Q('hands_on', 'trải nghiệm tự tay')]}})]},
 {'id': 'V11', 'group': 'soft', 'note': 'Bước 4 V11: không có ý cụ thể', 'turns': [
   T('cho t xem mấy cái hay hay',
     {'cards': {'min': 3, 'top_distinct_crafts': True}, 'follow_up_match': 'nghề nào|bao nhiêu người'})]},
 # --- Lỗi tầng AI thật 17/12: Flash thật trả "bỏ gốm" với trích dẫn "Bát Tràng" ---
 {'id': 'R1712-01', 'group': 'input', 'note': 'AI thật 17/12: bỏ làng không được bỏ nghề, kể cả khi model trả remove_crafts', 'turns': [
   T('Làm gốm cho 10 khách', {'crafts': ['pottery']}),
   T('Không muốn đi Bát Tràng, chỗ khác được không?', {'crafts': ['pottery'], 'excluded_villages': ['Bát Tràng']},
     {'remove_crafts': [Q('pottery', 'Bát Tràng')]})]},
]
for c in STEP1:
    c['source'] = 'bước 1 jade duyệt 16/12'; c['now'] = NOW; cases.append(c)
json.dump({'version': 1, 'note': 'Bộ test hợp đồng AI matching. Mỗi lượt: user, expect, model (câu trả lời của AI giả lập ở tầng code; không có = AI không giúp gì; "fail" = AI lỗi).', 'cases': cases},
          open('tests/contract/ai-matching/cases.json', 'w'), ensure_ascii=False, indent=1)
print(len(cases), sum(len(c['turns']) for c in cases))
