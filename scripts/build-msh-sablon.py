# Manisa Şehir Hastanesi örnek puantaj şablonunu üretir: msh_ornek_puantaj_sablonu.xlsx
# Kullanım (depo kökünde):  python3 scripts/build-msh-sablon.py
# Saatler manisa-sehir-hastanesi-import.js içindeki PAIRS / TEK_TIMES ile aynı olmalı.
import os
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'msh_ornek_puantaj_sablonu.xlsx')

# (başlık, giriş, çıkış, koyu renk, açık renk) — her vardiya kendi renginde, giriş/çıkış yan yana
VARDIYA = [
    ('VARDİYA 1', '06:10', '07:50', '1D4ED8', 'DBEAFE'),
    ('VARDİYA 2', '07:10', '08:15', '0F766E', 'CCFBF1'),
    ('VARDİYA 3', '13:40', '15:40', '7E22CE', 'F3E8FF'),
    ('VARDİYA 4', '16:10', '17:15', 'C2410C', 'FFEDD5'),
    ('VARDİYA 5', '22:10', '23:20', '4338CA', 'E0E7FF'),
    ('VARDİYA 6', '23:10', '00:15', 'BE185D', 'FCE7F3'),
]
TEK = ['09:15', '16:15', '18:15', '19:15']
TEK_DARK, TEK_LIGHT = 'B45309', 'FEF3C7'
ROUTES = ['Karaköy', 'Alaybey', 'Bozköy', 'Güzelyurt', 'Tekçam', 'Muradiye', 'Horozköy', 'Barbaros']
EXTRA_ROWS = 6  # yeni güzergah için boş satır

# Saat sırasına göre sütun grupları: vardiyalar giriş saatine, tekler kendi saatine göre
groups = [('v', v, v[1]) for v in VARDIYA] + [('t', t, t) for t in TEK]
groups.sort(key=lambda g: g[2])
columns = []  # (saat, yön, koyu, açık, grup başlığı, grup başı mı)
for kind, g, _ in groups:
    if kind == 'v':
        title, gi, ci, dark, light = g
        columns.append((gi, 'GİRİŞ', dark, light, f'{title}\n{gi} → {ci}', True))
        columns.append((ci, 'ÇIKIŞ', dark, light, None, False))
    else:
        columns.append((g, 'TEK', TEK_DARK, TEK_LIGHT, f'TEK SEFER\n{g}', True))

FIRST = 3  # C sütunu
LAST = FIRST + len(columns) - 1
thin = Side(style='thin', color='CBD5E1')
thick = Side(style='medium', color='475569')
center = Alignment(horizontal='center', vertical='center', wrap_text=True)
fill = lambda c: PatternFill('solid', fgColor='FF' + c)


def build_sheet(ws, date_text, example=False):
    ws.sheet_view.showGridLines = False
    ws.column_dimensions['A'].width = 5
    ws.column_dimensions['B'].width = 16
    for i in range(FIRST, LAST + 1):
        ws.column_dimensions[get_column_letter(i)].width = 11.5

    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=LAST)
    ws['A1'] = 'MANİSA ŞEHİR HASTANESİ — GÜNLÜK SERVİS PUANTAJI'
    ws['A1'].font = Font(bold=True, size=14, color='FFFFFF')
    ws['A1'].fill = fill('0F172A')
    ws['A1'].alignment = Alignment(horizontal='left', vertical='center', indent=1)
    ws.row_dimensions[1].height = 26

    # A2: içe aktarma tarihi buradan okur ("TARİH:GG.AA.YYYY") — sekme adıyla aynı olmalı
    ws['A2'] = f'TARİH:{date_text}' if date_text else 'ÖRNEK SAYFA — aktarılmaz'
    ws['A2'].font = Font(bold=True, size=12, color='0F172A')
    ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=4)
    ws.merge_cells(start_row=2, start_column=5, end_row=2, end_column=LAST)
    ws.cell(2, 5).value = ('← Sekmeyi kopyalayınca bu TARİH hücresini de değiştirin (sekme adıyla aynı olmalı).'
                           if date_text else 'Bu sayfa nasıl doldurulacağını gösterir; içe aktarırken atlanır.')
    ws.cell(2, 5).font = Font(italic=True, size=10, color='B91C1C')

    ws.merge_cells(start_row=3, start_column=1, end_row=3, end_column=LAST)
    ws['A3'] = ('NASIL DOLDURULUR?  Plakayı bir vardiyanın hem GİRİŞ hem ÇIKIŞ sütununa yazın = 1 VARDİYA.  '
                'Sadece birine yazarsanız = 1 TEK.  Sarı TEK SEFER sütunları = 1 TEK.  '
                'Giriş ve çıkış farklı güzergah satırında olabilir.')
    ws['A3'].font = Font(size=10, color='334155')
    ws['A3'].fill = fill('F1F5F9')
    ws['A3'].alignment = Alignment(wrap_text=True, vertical='center', indent=1)
    ws.row_dimensions[3].height = 32

    # 5: grup başlığı, 6: saat (içe aktarma bu satırı okur), 7: yön
    ws.row_dimensions[5].height = 30
    for r, txt in ((5, None), (6, 'NO'), (7, None)):
        ws.cell(r, 1, txt)
    ws.cell(6, 2, 'GÜZERGAH')
    for r in (5, 6, 7):
        for c in (1, 2):
            cell = ws.cell(r, c)
            cell.fill = fill('1F2937')
            cell.font = Font(bold=True, color='FFFFFF')
            cell.alignment = center
            cell.border = Border(left=thin, right=thin, top=thin, bottom=thin)
    ws.merge_cells(start_row=5, start_column=1, end_row=5, end_column=2)

    for i, (saat, yon, dark, light, title, start) in enumerate(columns):
        c = FIRST + i
        left = thick if start else thin
        right = thick if (i + 1 == len(columns) or columns[i + 1][5]) else thin
        if title:
            ws.cell(5, c, title)
            if yon != 'TEK':
                ws.merge_cells(start_row=5, start_column=c, end_row=5, end_column=c + 1)
        for r in (5, 6):
            cell = ws.cell(r, c)
            cell.fill = fill(dark)
            cell.font = Font(bold=True, color='FFFFFF', size=11 if r == 6 else 9)
            cell.alignment = center
            cell.border = Border(left=left, right=right, top=thin, bottom=thin)
        ws.cell(6, c).value = saat
        d = ws.cell(7, c, yon)
        d.fill = fill(light)
        d.font = Font(bold=True, color=dark, size=9)
        d.alignment = center
        d.border = Border(left=left, right=right, top=thin, bottom=thick)

    rows = ROUTES + [''] * EXTRA_ROWS
    for n, route in enumerate(rows):
        r = 8 + n
        ws.row_dimensions[r].height = 20
        ws.cell(r, 1, n + 1).alignment = center
        ws.cell(r, 2, route or None).font = Font(bold=True, color='0F172A')
        for c in (1, 2):
            ws.cell(r, c).border = Border(left=thin, right=thin, top=thin, bottom=thin)
            ws.cell(r, c).fill = fill('F8FAFC')
        for i, (saat, yon, dark, light, title, start) in enumerate(columns):
            c = FIRST + i
            left = thick if start else thin
            right = thick if (i + 1 == len(columns) or columns[i + 1][5]) else thin
            cell = ws.cell(r, c)
            cell.fill = fill(light)
            cell.alignment = center
            cell.font = Font(bold=True, color='0F172A', size=10)
            cell.border = Border(left=left, right=right, top=thin, bottom=thin)

    last = 8 + len(rows) - 1
    notes = [
        'NOT: Aynı plakanın aynı saatte iki güzergah satırında yazılması 1 sefer sayılır.',
        'Saat başlıklarını (6. satır) değiştirmeyin; sütun sırası önemli değildir.',
        'Bir hücreye birden fazla plaka yazılabilir: 45 J 0101 / 45 J 0202',
        'Aynı günü tekrar yüklemek o günün kayıtlarını günceller; dosyada olmayan eski kayıtlar silinmez (Fabrikalar › Puantaj sil).',
    ]
    for k, t in enumerate(notes):
        r = last + 2 + k
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=LAST)
        ws.cell(r, 1, t).font = Font(size=9, italic=True, color='64748B')

    if example:
        col = {(saat, yon): FIRST + i for i, (saat, yon, *_r) in enumerate(columns)}
        p1, p2 = '45 J 0101', '45 J 0202'
        for saat, yon in [('06:10', 'GİRİŞ'), ('07:50', 'ÇIKIŞ'), ('13:40', 'GİRİŞ'), ('15:40', 'ÇIKIŞ'),
                          ('22:10', 'GİRİŞ'), ('23:20', 'ÇIKIŞ'), ('09:15', 'TEK'), ('18:15', 'TEK')]:
            ws.cell(8, col[(saat, yon)], p1)
        ws.cell(9, col[('16:10', 'GİRİŞ')], p2)  # giriş Alaybey, çıkış Bozköy satırında → yine 1 vardiya
        ws.cell(10, col[('17:15', 'ÇIKIŞ')], p2)
        ws.cell(9, col[('07:10', 'GİRİŞ')], p2)  # çıkışı yok → 1 tek
        r = last + 5
        ws.merge_cells(start_row=r, start_column=1, end_row=r + 2, end_column=LAST)
        ws.cell(r, 1, f'SONUÇ:  {p1} → 3 VARDİYA (06:10→07:50, 13:40→15:40, 22:10→23:20) + 2 TEK (09:15, 18:15)\n'
                      f'{p2} → 1 VARDİYA (16:10 Alaybey → 17:15 Bozköy) + 1 TEK (07:10, çıkışı yok)')
        ws.cell(r, 1).font = Font(bold=True, size=11, color='065F46')
        ws.cell(r, 1).fill = fill('D1FAE5')
        ws.cell(r, 1).alignment = Alignment(wrap_text=True, vertical='center', indent=1)

    ws.freeze_panes = 'C8'
    ws.page_setup.orientation = 'landscape'
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True


wb = Workbook()
build_sheet(wb.active, '01.01.2027')
wb.active.title = '01.01.2027'
build_sheet(wb.create_sheet('02.01.2027'), '02.01.2027')
build_sheet(wb.create_sheet('ÖRNEK'), None, example=True)
wb.save(OUT)
print('yazıldı:', os.path.normpath(OUT))
