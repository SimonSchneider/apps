/**
 * What an amount field takes: a number as Go reads one, or arithmetic with
 * + - * / and parentheses, such as 500+23-294*1.23. Only the result is kept.
 * A value field also takes an uncertain value, as it is stored.
 *
 * Both throw where pefigo gives an error, with a message that says what is
 * wrong and where.
 */
import { parseFloat64, trimSpace } from "./gonum.ts";
import { decode, fixed, type Value } from "./uncertain.ts";

/** The value of a field that may be uncertain: an amount, which is a fixed value, or uniform(min,max), normal(mean,stddev) or fixed(x). */
export function parseValue(text: string): Value {
  // What starts as a number or a parenthesis is an amount. Spaces before it are not taken here, as they are for an amount alone.
  const amount = isDigit(text[0]) || (text[0] === "-" && isDigit(text[1])) || text[0] === "(";
  return amount ? fixed(parseAmount(text)) : decode(text);
}

export function parseAmount(text: string): number {
  const s = trimSpace(text);
  if (s === "") throw new Error("empty amount");
  // A number first, so that 1e-10 is not read as 1e minus 10.
  const number = parseFloat64(s);
  if (number !== null) return number;
  if (!looksLikeArithmetic(s)) throw new Error(`invalid amount: "${s}"`);
  return evaluate(s);
}

function looksLikeArithmetic(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    if ("+*/()".includes(s[i]!) || (s[i] === "-" && i > 0)) return true;
  }
  return false;
}

type Token = { kind: "number"; value: number } | { kind: "+" | "-" | "*" | "/" | "(" | ")" | "end" };

function isDigit(c: string | undefined): boolean {
  return c !== undefined && c >= "0" && c <= "9";
}

function evaluate(s: string): number {
  let pos = 0;

  function next(): Token {
    while (s[pos] === " " || s[pos] === "\t") pos++;
    const c = s[pos];
    if (c === undefined) return { kind: "end" };
    if (c === "+" || c === "-" || c === "*" || c === "/" || c === "(" || c === ")") {
      pos++;
      return { kind: c };
    }
    if (!isDigit(c)) throw new Error(`unexpected character '${c}' at position ${pos}`);
    // Digits, a fraction and an exponent, each as far as it goes: 1e is read as one number, and then isn't one.
    const start = pos;
    while (isDigit(s[pos])) pos++;
    if (s[pos] === ".") {
      pos++;
      while (isDigit(s[pos])) pos++;
    }
    if (s[pos] === "e" || s[pos] === "E") {
      pos++;
      if (s[pos] === "+" || s[pos] === "-") pos++;
      while (isDigit(s[pos])) pos++;
    }
    const value = parseFloat64(s.slice(start, pos));
    if (value === null) throw new Error(`invalid number "${s.slice(start, pos)}"`);
    return { kind: "number", value };
  }

  let token = next();

  function sum(): number {
    let value = product();
    while (token.kind === "+" || token.kind === "-") {
      const plus = token.kind === "+";
      token = next();
      const right = product();
      value = plus ? value + right : value - right;
    }
    return value;
  }

  function product(): number {
    let value = factor();
    while (token.kind === "*" || token.kind === "/") {
      const times = token.kind === "*";
      token = next();
      const right = factor();
      if (!times && right === 0) throw new Error("division by zero");
      value = times ? value * right : value / right;
    }
    return value;
  }

  function factor(): number {
    if (token.kind === "number") {
      const value = token.value;
      token = next();
      return value;
    }
    if (token.kind === "(") {
      token = next();
      const value = sum();
      if (token.kind !== ")") throw new Error("missing closing parenthesis");
      token = next();
      return value;
    }
    if (token.kind === "-") {
      token = next();
      return -factor();
    }
    throw new Error(`unexpected token at position ${pos}`);
  }

  const value = sum();
  if (token.kind !== "end") throw new Error("unexpected token after expression");
  return value;
}
