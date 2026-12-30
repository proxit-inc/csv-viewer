use std::borrow::Cow;

/// How many broken quotes are reported by line number.
const MAX_LINES: usize = 5;

/// Quoted values that aren't closed where the value ends.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct BrokenQuotes {
    pub count: usize,
    /// Line numbers (from 1) of the first few.
    pub lines: Vec<usize>,
    /// The first one as it is in the file, up to the end of the value.
    pub first: Option<String>,
}

/// Looks for values that start with `"` but have no closing `"` before the
/// next delimiter or line end, and returns the text with those quotes escaped,
/// so that they are read as a part of the value: `"b` becomes `"""b"`.
///
/// DuckDB can't be left to deal with them. One near the start of a file makes
/// it read the whole file as if quotes meant nothing, which splits up all
/// correct values with a delimiter in them.
///
/// Files that write a quote inside a value as `\"` instead of `""` are left to
/// DuckDB, which detects that.
pub fn escape_broken_quotes(text: &str, delimiter: char) -> (Cow<'_, str>, BrokenQuotes) {
    let (escaped, found) = escape(text, delimiter, false);
    if found.count > 0 && text.contains("\\\"") && escape(text, delimiter, true).1.count == 0 {
        return (Cow::Borrowed(text), BrokenQuotes::default());
    }
    (escaped, found)
}

fn escape(text: &str, delimiter: char, backslash: bool) -> (Cow<'_, str>, BrokenQuotes) {
    let bytes = text.as_bytes();
    let mut buffer = [0; 4];
    let delimiter = delimiter.encode_utf8(&mut buffer).as_bytes();
    let mut found = BrokenQuotes::default();
    let mut escaped = String::new();
    // How much of `text` is in `escaped`.
    let mut copied = 0;
    let mut line = 1;
    let mut is_value_start = true;
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'"' && is_value_start {
            is_value_start = false;
            let closing = closing_quote(bytes, i, backslash);
            if let Some(end) = closing.filter(|&end| is_value_end(&bytes[end + 1..], delimiter)) {
                line += bytes[i..end].iter().filter(|&&b| b == b'\n').count();
                i = end + 1;
                continue;
            }
            // Where the value was meant to end is unknown; take the first
            // place where it can.
            let end = (i + 1..bytes.len())
                .find(|&n| is_value_end(&bytes[n..], delimiter))
                .unwrap_or(bytes.len());
            let value = &text[i..end];
            escaped.push_str(&text[copied..i]);
            escaped.push('"');
            escaped.push_str(&value.replace('"', "\"\""));
            escaped.push('"');
            copied = end;
            i = end;

            found.count += 1;
            if found.lines.len() < MAX_LINES && found.lines.last() != Some(&line) {
                found.lines.push(line);
            }
            found.first.get_or_insert_with(|| value.to_string());
        } else if bytes[i] == b'\n' {
            line += 1;
            is_value_start = true;
            i += 1;
        } else if bytes[i..].starts_with(delimiter) {
            is_value_start = true;
            i += delimiter.len();
        } else {
            is_value_start = false;
            i += 1;
        }
    }
    if found.count == 0 {
        return (Cow::Borrowed(text), found);
    }
    escaped.push_str(&text[copied..]);
    (Cow::Owned(escaped), found)
}

/// The `"` that closes the one at `start`; `""`, or `\"` with `backslash`,
/// stands for a quote inside.
fn closing_quote(bytes: &[u8], start: usize, backslash: bool) -> Option<usize> {
    let mut i = start + 1;
    while i < bytes.len() {
        if backslash && bytes[i] == b'\\' {
            i += 2;
        } else if bytes[i] != b'"' {
            i += 1;
        } else if bytes.get(i + 1) == Some(&b'"') {
            i += 2;
        } else {
            return Some(i);
        }
    }
    None
}

fn is_value_end(rest: &[u8], delimiter: &[u8]) -> bool {
    matches!(rest.first(), None | Some(b'\n' | b'\r')) || rest.starts_with(delimiter)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines(text: &str) -> Vec<usize> {
        escape_broken_quotes(text, ',').1.lines
    }

    #[test]
    fn accepts_quotes_that_are_closed() {
        for text in [
            "",
            "id,name\n1,a\n",
            "id,name\r\n1,\"a, b\"\r\n2,\"say \"\"hi\"\"\"\r\n",
            "id,name\n1,\"two\nlines, and\n\"\"more\"\"\"\n2,\"\"",
            "id,name\n1,5\" pipe\n2,\"\"\"\"\n",
        ] {
            let (escaped, found) = escape_broken_quotes(text, ',');
            assert_eq!((escaped.as_ref(), found), (text, BrokenQuotes::default()));
        }
    }

    #[test]
    fn finds_the_line_where_a_broken_quote_starts() {
        assert_eq!(lines("id,name\n1,a\n2,\"b\n3,c\n"), [3]);
        assert_eq!(lines("id,name\n1,\"a\nb\"\n2,\"b\n3,\"c\"\n4,\"d\"\n"), [4]);
        assert_eq!(lines("id,name\n1,\"a\"x\n2,\"b\"\n3,\"c\"y\n"), [2, 4]);
        assert_eq!(lines("id,name\r\n1,\"a"), [2]);
    }

    #[test]
    fn counts_all_but_lists_only_the_first_few() {
        let text = "1\t\"あ\"x\tb\n".repeat(20);
        let (_, found) = escape_broken_quotes(&text, '\t');
        assert_eq!(found.count, 20);
        assert_eq!(found.lines, [1, 2, 3, 4, 5]);
        assert_eq!(found.first.as_deref(), Some("\"あ\"x"));
    }

    #[test]
    fn accepts_quotes_escaped_with_a_backslash() {
        let text = "id,note\n1,\"say \\\"hi\\\", ok\"\n2,\"C:\\\\\"\n";
        assert_eq!(escape_broken_quotes(text, ',').1.count, 0);
        // Not with a broken one besides, and not the end of a path.
        assert_eq!(
            escape_broken_quotes(&format!("{text}3,\"b\n"), ',').1.count,
            2
        );
        assert_eq!(lines("1,\"C:\\\"\n2,\"b\n"), [2]);
    }

    #[test]
    fn escapes_only_the_broken_quotes() {
        let escape = |text: &str| escape_broken_quotes(text, ',').0.into_owned();
        assert_eq!(
            escape("1,\"a, b\"\r\n2,\"b\r\n3,\"c\"\r\n"),
            "1,\"a, b\"\r\n2,\"\"\"b\"\r\n3,\"c\"\r\n"
        );
        assert_eq!(escape("\"a\"x,\"b\",\"c"), "\"\"\"a\"\"x\",\"b\",\"\"\"c\"");
        assert_eq!(escape("\"a, b\"x\n"), "\"\"\"a\", b\"x\n");
    }
}
