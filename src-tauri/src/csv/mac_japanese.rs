//! The Shift_JIS of the classic Mac OS, still written by Mac apps ("Japanese
//! (Mac OS)"). It has `①`, `Ⅱ` and `㈱` at other places than Windows, whose
//! Shift_JIS shows them as unreadable or, worse, as something else: `㈱` as `⑭`.

use std::{collections::HashMap, sync::LazyLock};

use encoding_rs::SHIFT_JIS;

/// The characters that Windows has elsewhere or not at all, as macOS converts
/// them. `〜`, `−` and `¥` are left to the Shift_JIS of Windows like the rest,
/// so that the same bytes don't become `〜` in one file and `～` in another.
static TABLE: LazyLock<HashMap<u16, &str>> = LazyLock::new(|| {
    include_str!("mac_japanese.txt")
        .lines()
        .filter_map(|line| {
            let (code, text) = line.split_once(' ')?;
            Some((u16::from_str_radix(code, 16).ok()?, text))
        })
        .collect()
});

/// The text, and whether something in it couldn't be read.
pub fn decode(raw: &[u8]) -> (String, bool) {
    let mut text = String::with_capacity(raw.len() * 2);
    let mut had_errors = false;
    let mut read_as_windows = |text: &mut String, bytes: &[u8]| {
        let (part, errors) = SHIFT_JIS.decode_without_bom_handling(bytes);
        text.push_str(&part);
        had_errors |= errors;
    };
    // Where the part begins that isn't in `text` yet.
    let mut start = 0;
    let mut i = 0;
    while i < raw.len() {
        let trail = raw
            .get(i + 1)
            .filter(|b| matches!(b, 0x40..=0x7E | 0x80..=0xFC));
        let (found, len) = match (raw[i], trail) {
            (0x80, _) => (Some("\\"), 1),
            (0xA0, _) => (Some("\u{A0}"), 1),
            (0xFD, _) => (Some("©"), 1),
            (0xFE, _) => (Some("™"), 1),
            (0xFF, _) => (Some("…"), 1),
            (lead @ (0x81..=0x9F | 0xE0..=0xFC), Some(&trail)) => {
                let code = u16::from_be_bytes([lead, trail]);
                (TABLE.get(&code).copied(), 2)
            }
            _ => (None, 1),
        };
        if let Some(found) = found {
            read_as_windows(&mut text, &raw[start..i]);
            text.push_str(found);
            start = i + len;
        }
        i += len;
    }
    read_as_windows(&mut text, &raw[start..]);
    (text, had_errors)
}

/// Whether there is a character that only the Mac has at that place, rather
/// than just a damaged one.
pub fn is_used_in(raw: &[u8]) -> bool {
    let mut i = 0;
    while i + 1 < raw.len() {
        let is_pair = matches!(raw[i], 0x81..=0x9F | 0xE0..=0xFC)
            && matches!(raw[i + 1], 0x40..=0x7E | 0x80..=0xFC);
        if is_pair {
            let pair = &raw[i..i + 2];
            if TABLE.contains_key(&u16::from_be_bytes([pair[0], pair[1]]))
                && SHIFT_JIS.decode_without_bom_handling(pair).1
            {
                return true;
            }
        }
        i += if is_pair { 2 } else { 1 };
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_characters_that_windows_has_elsewhere() {
        // Converted by macOS: `Ⅱ①㈱㍻㎡ⅳ`, `東京ｱ,A` around them.
        let raw = b"\x93\x8C\x8B\x9E\x85\xA0\x85\x40\x87\x4D\x87\xE8\x86\x46\x85\xB6\xB1,A\xFD";
        let (text, had_errors) = decode(raw);
        assert!(!had_errors, "{text}");
        assert_eq!(text, "東京Ⅱ①㈱㍻㎡ⅳｱ,A©");
    }

    #[test]
    fn reads_everything_else_as_windows_does() {
        let same = SHIFT_JIS.encode("ソ表ー～－\\100,ｶﾅ\n").0;
        assert_eq!(decode(&same), ("ソ表ー～－\\100,ｶﾅ\n".to_string(), false));
    }

    #[test]
    fn tells_its_own_characters_from_damaged_ones() {
        for raw in [&b"a\x85\x40"[..], b"\x93\x8C\x87\xE8"] {
            assert!(is_used_in(raw), "{raw:x?}");
        }
        // `①` of Windows, stray bytes, and a pair that isn't one: `\x93\x85`, `@`.
        for raw in [&b"\x87\x40\xFF\x80"[..], b"\x93\x85\x40", b"\x85"] {
            assert!(!is_used_in(raw), "{raw:x?}");
        }
    }

    #[test]
    fn says_what_it_cannot_read() {
        assert_eq!(decode(b"a\x85"), ("a\u{FFFD}".to_string(), true));
        assert!(decode(b"\x85\xFC,b").1);
    }
}
