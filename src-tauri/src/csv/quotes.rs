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
/// next delimiter or line end. DuckDB doesn't report these: one near the
/// start of a file makes it read the whole file as if quotes meant nothing.
pub fn find_broken_quotes(text: &str, delimiter: char) -> BrokenQuotes {
    let bytes = text.as_bytes();
    let mut buffer = [0; 4];
    let delimiter = delimiter.encode_utf8(&mut buffer).as_bytes();
    let mut found = BrokenQuotes::default();
    let mut line = 1;
    let mut is_value_start = true;
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'"' && is_value_start {
            is_value_start = false;
            let closing = closing_quote(bytes, i);
            if let Some(end) = closing.filter(|&end| is_value_end(&bytes[end + 1..], delimiter)) {
                line += bytes[i..end].iter().filter(|&&b| b == b'\n').count();
                i = end + 1;
                continue;
            }
            let rest = text[i..].lines().next().unwrap_or_default();
            found.count += 1;
            if found.lines.len() < MAX_LINES {
                found.lines.push(line);
            }
            if found.first.is_none() {
                let value = rest.as_bytes();
                let len = (0..value.len())
                    .find(|&n| value[n..].starts_with(delimiter))
                    .unwrap_or(value.len());
                found.first = Some(rest[..len].to_string());
            }
            // Up to the end of the file there is no other quote to look at.
            if closing.is_none() {
                break;
            }
            // Where the value was meant to end is unknown; go on with the
            // next line.
            i += rest.len();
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
    found
}

/// The `"` that closes the one at `start`; `""` stands for a quote inside.
fn closing_quote(bytes: &[u8], start: usize) -> Option<usize> {
    let mut i = start + 1;
    while i < bytes.len() {
        if bytes[i] != b'"' {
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
        find_broken_quotes(text, ',').lines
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
            assert_eq!(find_broken_quotes(text, ','), BrokenQuotes::default());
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
        let found = find_broken_quotes(&"1\t\"あ\"x\tb\n".repeat(20), '\t');
        assert_eq!(found.count, 20);
        assert_eq!(found.lines, [1, 2, 3, 4, 5]);
        assert_eq!(found.first.as_deref(), Some("\"あ\"x"));
    }
}
