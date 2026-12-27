import csv
import os
import random
import string
import sys
import zipfile
from xml.sax.saxutils import escape


def gen(filename, rows, encoding="utf-8", delimiter=",", cities=None):
    os.makedirs(os.path.dirname(filename) or ".", exist_ok=True)
    headers = ["id", "name", "city", "category", "value", "date"]
    cities = cities or ["Tokyo", "Osaka", "Nagoya", "Fukuoka", "Sapporo"]
    cats = ["A", "B", "C", "D"]

    with open(filename, "w", newline="", encoding=encoding) as f:
        w = csv.writer(f, delimiter=delimiter)
        w.writerow(headers)
        for i in range(1, rows + 1):
            w.writerow(
                [
                    i,
                    "".join(random.choices(string.ascii_letters, k=8)),
                    random.choice(cities),
                    random.choice(cats),
                    round(random.uniform(100, 10000), 2),
                    f"2024-{random.randint(1, 12):02d}-{random.randint(1, 28):02d}",
                ]
            )
    print(f"✓ {filename}: {rows} rows, {encoding}, delimiter={repr(delimiter)}")


# Values that break a table when it is pasted into a spreadsheet unquoted.
COPY_ROWS = [
    ["code", "note", "city"],
    ["001", "line 1\nline 2", "東京"],
    ["002", "a\tb", "大阪"],
    ["003", '5" disk', "名古屋"],
    ["004", '"quoted" word', ""],
    ["005", "", "福岡"],
    ["006", "a, b; c", " 札幌 "],
    ["007", '"tab\there"\nand a line', "end"],
]


def gen_copy_cells(csv_name, xlsx_name):
    """The same table as a CSV to copy from and as the Excel file expected after pasting."""
    with open(csv_name, "w", newline="", encoding="utf-8") as f:
        csv.writer(f, lineterminator="\n").writerows(COPY_ROWS)

    rows = "".join(
        "<row>"
        + "".join(
            f'<c t="inlineStr"><is><t xml:space="preserve">{escape(v)}</t></is></c>'
            for v in row
        )
        + "</row>"
        for row in COPY_ROWS
    )
    head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    pkg = "http://schemas.openxmlformats.org/package/2006"
    mime = "application/vnd.openxmlformats-officedocument.spreadsheetml"
    parts = {
        "[Content_Types].xml": f'<Types xmlns="{pkg}/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        f'<Override PartName="/xl/workbook.xml" ContentType="{mime}.sheet.main+xml"/>'
        f'<Override PartName="/xl/worksheets/sheet1.xml" ContentType="{mime}.worksheet+xml"/>'
        "</Types>",
        "_rels/.rels": f'<Relationships xmlns="{pkg}/relationships">'
        f'<Relationship Id="rId1" Type="{rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        "xl/workbook.xml": f'<workbook xmlns="{main}" xmlns:r="{rel}"><sheets>'
        '<sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels": f'<Relationships xmlns="{pkg}/relationships">'
        f'<Relationship Id="rId1" Type="{rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
        "xl/worksheets/sheet1.xml": f'<worksheet xmlns="{main}"><sheetData>{rows}</sheetData></worksheet>',
    }
    with zipfile.ZipFile(xlsx_name, "w") as z:
        for name, xml in parts.items():
            # A fixed date, so that generating it again gives the same file.
            z.writestr(zipfile.ZipInfo(name, (2020, 1, 1, 0, 0, 0)), head + xml)
    print(f"✓ {csv_name}, {xlsx_name}")


if __name__ == "__main__":
    gen("test-data/utf8_100k.csv", 100_000)
    gen(
        "test-data/sjis_sample.csv",
        10_000,
        encoding="shift_jis",
        cities=["東京", "大阪", "名古屋", "福岡", "札幌"],
    )
    gen("test-data/tab_delimited.tsv", 10_000, delimiter="\t")
    gen("test-data/small.csv", 100)
    gen_copy_cells("test-data/copy_cells.csv", "test-data/copy_cells.xlsx")

    # Manual fixture for the >1,000,000-row warning notice
    # (LargeFileNotice). Opt-in only: ~45MB, and
    # test-data/large_*.csv is gitignored rather than committed.
    if "--large" in sys.argv:
        gen("test-data/large_1_2m.csv", 1_200_000)
