"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// index.ts
var pesa_exports = {};
__export(pesa_exports, {
  Money: () => Money,
  PreciseNumber: () => PreciseNumber,
  getMoneyMaker: () => getMoneyMaker,
  getPreciseNumberMaker: () => getPreciseNumberMaker,
  p: () => p,
  pesa: () => pesa
});
module.exports = __toCommonJS(pesa_exports);

// src/consts.ts
var MIN_PREC = 0;
var MAX_PREC = 36;
var DEF_PREC = 6;
var DEF_DISP = 3;
var USE_BNKR = true;

// src/utils.ts
function replaceDelimiters(value) {
  if (typeof value === "string") {
    return value.replace(/[_,]/g, "");
  }
  return value;
}
function scaler(value, precision) {
  value = replaceDelimiters(value);
  throwIfNotValid(value);
  value = stripZeros(value);
  const fractionalLength = getFractionalLength(value);
  const stringRep = typeof value === "number" ? value.toString() : value;
  const floatRep = typeof value === "string" ? parseFloat(value) : value;
  const parts = stringRep.split(".");
  const whole = parts[0];
  const fractional = parts[1] ?? "";
  let stringBigRep = whole + fractional;
  stringBigRep = stringBigRep === "-0" ? "0" : stringBigRep;
  let bigRep = BigInt(stringBigRep);
  if (precision > fractionalLength) {
    bigRep *= 10n ** BigInt(precision - fractionalLength);
  } else {
    bigRep /= 10n ** BigInt(fractionalLength - precision);
    if (parseInt(fractional[precision]) > 4) {
      bigRep += floatRep >= 0 ? 1n : -1n;
    }
  }
  return bigRep;
}
function getFractionalLength(value) {
  const string = value.toString();
  const whereIsTheDot = string.indexOf(".") + 1;
  if (whereIsTheDot === 0) {
    return 0;
  }
  return string.substring(whereIsTheDot).length;
}
function throwIfNotValid(value) {
  const type = typeof value;
  if (type === "string" && !getIsInputValid(value)) {
    throw Error(`invalid input '${value}' of type '${type}'`);
  }
}
function getIsInputValid(value) {
  const hasMatch = value.match(/^-?\d*(?:(?:\.?\d)|(?:\d\.?))\d*$/);
  return Boolean(hasMatch);
}
function toDecimalString(value, precision) {
  const isNegative = value < 0;
  let stringRep = value.toString();
  stringRep = isNegative ? stringRep.slice(1) : stringRep;
  const d = stringRep.length - precision;
  const sign = isNegative ? "-" : "";
  if (d < 0) {
    return sign + stripZeros("0." + "0".repeat(Math.abs(d)) + stringRep);
  } else if (d === 0) {
    return sign + stripZeros("0." + stringRep);
  }
  const whole = stringRep.slice(0, d) || "0";
  const fractional = stringRep.slice(d);
  if (fractional.length) {
    return sign + stripZeros(`${whole}.${fractional}`);
  }
  return sign + whole;
}
function stripZeros(value) {
  if (typeof value === "string" && value.includes(".") && value.endsWith("0")) {
    let [fractional, whole] = value.split(".");
    whole = whole.replace(/0*$/, "");
    whole = whole.length > 0 ? `.${whole}` : whole;
    return fractional + whole;
  }
  return value;
}
function getIsCurrencyCode(code) {
  return !!code.match(/^[A-Z]{3}$/);
}
function throwIfInvalidCurrencyCode(code) {
  if (!getIsCurrencyCode(code)) {
    throw Error(`invalid currency code '${code}'`);
  }
}
function getConversionRateKey(from, to) {
  const keys = [from, to];
  keys.forEach(throwIfInvalidCurrencyCode);
  return keys.join("-");
}
function matchPrecision(value, from, to) {
  if (from > to) {
    return value / 10n ** BigInt(from - to);
  } else if (from < to) {
    return value * 10n ** BigInt(to - from);
  }
  return value;
}
function throwRateNotProvided(from, to) {
  throw Error(`rate not provided for conversion from ${from} to ${to}`);
}

// src/preciseNumber.ts
var PreciseNumber = class _PreciseNumber {
  #precision;
  #value;
  #bankersRounding;
  /* ---------------------------------
   * Private methods
   * ---------------------------------*/
  #throwIfInvalidInput(...values) {
    values.forEach((value) => {
      if (value === 0 || value === 0n) {
        return;
      }
      if (Number.isNaN(value) || value === Infinity || value === -Infinity || !value) {
        throw Error(`invalid value ${value} found`);
      }
    });
  }
  #scaleAndConvert(value) {
    if (value instanceof _PreciseNumber) {
      return matchPrecision(value.integer, value.precision, this.precision);
    }
    if (typeof value === "bigint") {
      return value;
    }
    return scaler(value, this.#precision);
  }
  #neutralizedMul(product, neutralizer) {
    const final = product / neutralizer;
    const temp = product.toString();
    const roundingNum = parseInt(temp.charAt(temp.length - this.#precision) || "0") > 4 ? 1n : 0n;
    return final + roundingNum;
  }
  #executeOperation(operator, ...values) {
    this.#throwIfInvalidInput(...values);
    const neutralizer = 10n ** BigInt(this.#precision);
    const prAmounts = values.map(this.#scaleAndConvert, this);
    const finalAmount = prAmounts.reduce((a, b) => {
      switch (operator) {
        case "+" /* Add */:
          return a + b;
        case "-" /* Sub */:
          return a - b;
        case "/" /* Div */:
          return a * neutralizer / b;
        case "*" /* Mul */:
          return this.#neutralizedMul(a * b, neutralizer);
        default:
          return 0n;
      }
    });
    const result = new _PreciseNumber(0n, this.#precision);
    result._setInnerValue(finalAmount);
    return result;
  }
  #executeComparison(comparator, valueA, valueB) {
    this.#throwIfInvalidInput(valueA, valueB);
    const prAmountA = this.#scaleAndConvert(valueA);
    const prAmountB = this.#scaleAndConvert(valueB);
    switch (comparator) {
      case "===":
        return prAmountA === prAmountB;
      case ">":
        return prAmountA > prAmountB;
      case "<":
        return prAmountA < prAmountB;
      case ">=":
        return prAmountA >= prAmountB;
      case "<=":
        return prAmountA <= prAmountB;
      default:
        return false;
    }
  }
  #validateAndGetPrecision(precision) {
    precision = Math.round(precision);
    if (precision > MAX_PREC || precision < MIN_PREC) {
      throw Error(`precision should be between ${MIN_PREC} and ${MAX_PREC}`);
    }
    return precision;
  }
  static #splitInput(values) {
    return [values[0], values.slice(1)];
  }
  /* ---------------------------------
   * Constructor and others
   * ---------------------------------*/
  constructor(value = 0n, precision = DEF_PREC, bankersRounding = USE_BNKR) {
    precision = this.#validateAndGetPrecision(precision);
    this.#value = 0n;
    this.#precision = precision;
    this.#bankersRounding = bankersRounding;
    this.value = value;
  }
  _setInnerValue(value) {
    this.#throwIfInvalidInput(value);
    this.#value = value;
  }
  round(to, bankersRounding) {
    bankersRounding ??= this.#bankersRounding;
    this.#throwIfInvalidInput(to);
    to = to >= 0 ? to : 0;
    const diff = to - this.#precision;
    const isNeg = this.#value < 0;
    let stringRep = this.#value.toString().slice(isNeg ? 1 : 0);
    if (stringRep.length < this.precision) {
      stringRep = "0".repeat(this.precision - stringRep.length) + stringRep;
    }
    const dpoint = stringRep.length - this.precision;
    const whole = stringRep.slice(0, dpoint) || "0";
    const fraction = stringRep.slice(dpoint);
    const trailingZeros = "0".repeat(Math.max(0, diff));
    const ultimateDigit = parseInt(fraction[to]);
    const isMid = ultimateDigit === 5 && [...fraction.slice(to + 1)].every((d) => d === "0");
    let roundingDigit = (ultimateDigit || 0) <= 4 ? 0n : isNeg && isMid ? 0n : 1n;
    if (bankersRounding && isMid && trailingZeros.length === 0) {
      const penultimateDigit = parseInt(to - 1 >= 0 ? fraction[to - 1] : whole[dpoint - 1]) || 0;
      roundingDigit = penultimateDigit % 2 === 0 ? 0n : 1n;
    }
    let lowPrescisionRep = (BigInt(whole + fraction.slice(0, to) + trailingZeros) + roundingDigit).toString();
    if (lowPrescisionRep.length < to) {
      lowPrescisionRep = "0".repeat(to - lowPrescisionRep.length) + lowPrescisionRep;
    }
    const newDpoint = lowPrescisionRep.length - to;
    const newWhole = lowPrescisionRep.slice(0, newDpoint) || "0";
    const newFractional = lowPrescisionRep.slice(newDpoint);
    const tail = "." + newFractional + "0".repeat(to - newFractional.length);
    const noSign = newWhole + (tail !== "." ? tail : "");
    return (!isNeg || [...noSign].filter((d) => d !== ".").every((d) => d === "0") ? "" : "-") + noSign;
  }
  clip(to) {
    this.#throwIfInvalidInput(to);
    return new _PreciseNumber(this.round(to), this.#precision);
  }
  copy() {
    const pn = new _PreciseNumber(0n, this.#precision);
    pn._setInnerValue(this.#value);
    return pn;
  }
  /* ---------------------------------
   * Getters and Setters
   * ---------------------------------*/
  get value() {
    return Number(this.#value) / Math.pow(10, this.#precision);
  }
  set value(value) {
    this.#throwIfInvalidInput(value);
    this.#value = this.#scaleAndConvert(value);
  }
  get float() {
    return this.value;
  }
  get integer() {
    return this.#value;
  }
  get precision() {
    return this.#precision;
  }
  set precision(precision) {
    precision = this.#validateAndGetPrecision(precision);
    this.#value = matchPrecision(this.#value, this.precision, this.#precision);
    this.#precision = this.#precision;
  }
  /* ---------------------------------
   * Getters and Setters (Convenience)
   * ---------------------------------*/
  get v() {
    return this.value;
  }
  set v(value) {
    this.value = value;
  }
  get i() {
    return this.integer;
  }
  /* ---------------------------------
   * Operator Methods
   * ---------------------------------*/
  add(...values) {
    return this.#executeOperation("+" /* Add */, ...[this, ...values]);
  }
  sub(...values) {
    return this.#executeOperation("-" /* Sub */, ...[this, ...values]);
  }
  mul(...values) {
    return this.#executeOperation("*" /* Mul */, ...[this, ...values]);
  }
  div(...values) {
    return this.#executeOperation("/" /* Div */, ...[this, ...values]);
  }
  /* ---------------------------------
   * Static Operator Methods
   * ---------------------------------*/
  static add(...values) {
    const [first, remaining] = this.#splitInput(values);
    return new this(first).add(...remaining);
  }
  static sub(...values) {
    const [first, remaining] = this.#splitInput(values);
    return new this(first).sub(...remaining);
  }
  static mul(...values) {
    const [first, remaining] = this.#splitInput(values);
    return new this(first).mul(...remaining);
  }
  static div(...values) {
    const [first, remaining] = this.#splitInput(values);
    return new this(first).div(...remaining);
  }
  /* ---------------------------------
   * Comparator Methods
   * ---------------------------------*/
  eq(value) {
    return this.#executeComparison("===" /* Eq */, this, value);
  }
  gt(value) {
    return this.#executeComparison(">" /* Gt */, this, value);
  }
  lt(value) {
    return this.#executeComparison("<" /* Lt */, this, value);
  }
  gte(value) {
    return this.#executeComparison(">=" /* Gte */, this, value);
  }
  lte(value) {
    return this.#executeComparison("<=" /* Lte */, this, value);
  }
  /* ---------------------------------
   * Static Comparator Methods
   * ---------------------------------*/
  static eq(valueA, valueB) {
    return new this(valueA).eq(valueB);
  }
  static gt(valueA, valueB) {
    return new this(valueA).gt(valueB);
  }
  static lt(valueA, valueB) {
    return new this(valueA).lt(valueB);
  }
  static gte(valueA, valueB) {
    return new this(valueA).gte(valueB);
  }
  static lte(valueA, valueB) {
    return new this(valueA).lte(valueB);
  }
  /* ---------------------------------
   * Checks
   * ---------------------------------*/
  isPositive() {
    return this.#value > 0n;
  }
  isNegative() {
    return this.#value < 0n;
  }
  isZero() {
    return this.#value === 0n;
  }
  /* ---------------------------------
   * Special methods
   * ---------------------------------*/
  toString() {
    return toDecimalString(this.#value, this.#precision);
  }
  toJSON() {
    return toDecimalString(this.#value, this.#precision);
  }
  valueOf() {
    return this.#value;
  }
};

// src/money.ts
var Money = class _Money {
  #currency;
  #wrapper;
  #preciseNumber;
  #conversionRates;
  constructor(amount, options = {}) {
    this.#preciseNumber = new PreciseNumber(
      amount,
      options.precision ?? DEF_PREC,
      options.bankersRounding ?? USE_BNKR
    );
    this.#currency = "";
    this.#conversionRates = /* @__PURE__ */ new Map();
    this.#wrapper = options.wrapper ?? ((m) => m);
    this.display = options.display ?? DEF_DISP;
    const { currency, rates } = options;
    if (currency) {
      this.currency(currency);
    }
    if (rates) {
      this.rate(rates);
    }
    return this.#wrapper(this);
  }
  /* ---------------------------------
   * Getters and setters
   * ---------------------------------*/
  get float() {
    return this.#preciseNumber.value;
  }
  get options() {
    const rates = Array.from(this.#conversionRates.keys()).map(
      (k) => {
        const [from, to] = k.split("-");
        const rate = this.#conversionRates.get(k) ?? -1;
        return { from, to, rate };
      }
    );
    return {
      currency: this.#currency,
      precision: this.#preciseNumber.precision,
      display: this.display,
      rates
    };
  }
  get preciseNumber() {
    return this.#preciseNumber;
  }
  get internal() {
    const bigint = this.#preciseNumber.integer;
    const precision = this.#preciseNumber.precision;
    return { bigint, precision };
  }
  get conversionRates() {
    return new Map(this.#conversionRates);
  }
  get store() {
    const { precision } = this.#preciseNumber;
    return this.#preciseNumber.round(precision);
  }
  /* ---------------------------------
   * Internal functions
   * ---------------------------------*/
  _setConversionRates(rates) {
    if (this.#conversionRates.size === 0) {
      this.#conversionRates = new Map(rates);
    }
  }
  #throwCurrencyNotSetIfNotSet() {
    if (!this.#currency) {
      throw Error("currency has not been set for conversion");
    }
  }
  #copySelf(value, currency = "") {
    const options = {
      currency: currency || this.#currency,
      precision: this.#preciseNumber.precision,
      display: this.display,
      wrapper: this.#wrapper
    };
    const result = new _Money(value, options);
    result._setConversionRates(this.#conversionRates);
    return result;
  }
  #convertInput(value, currency, rate) {
    let rhs;
    const valueIsMoney = value instanceof _Money;
    if (valueIsMoney) {
      rhs = value.preciseNumber;
      currency = value.getCurrency() || currency;
    } else {
      rhs = new PreciseNumber(value, this.#preciseNumber.precision);
    }
    if (currency && currency !== this.#currency) {
      let finalRate;
      if (rate) {
        finalRate = rate;
      }
      if (!finalRate && valueIsMoney) {
        try {
          finalRate = value.getConversionRate(currency, this.#currency);
        } catch {
        }
      }
      if (!finalRate) {
        try {
          finalRate = this.getConversionRate(currency, this.#currency);
        } catch {
        }
      }
      if (!finalRate) {
        throwRateNotProvided(currency, this.#currency);
      }
      rhs = rhs.mul(finalRate ?? 1);
    }
    let lhs = this.#preciseNumber;
    return { lhs, rhs };
  }
  /* ---------------------------------
   * User facing functions (chainable)
   * ---------------------------------*/
  currency(value) {
    if (!this.#currency) {
      throwIfInvalidCurrencyCode(value);
      this.#currency = value;
    }
    return this;
  }
  rate(input, rate) {
    if (typeof input === "string") {
      this.#throwCurrencyNotSetIfNotSet();
    }
    if (typeof input === "string" && typeof rate === "undefined") {
      throwRateNotProvided(this.#currency, input);
    }
    let settings;
    if (input instanceof Array) {
      settings = input;
    } else if (typeof input === "string") {
      settings = [
        {
          from: this.#currency,
          to: input,
          rate: rate ?? 1
          // It will never be '1' there's a guard clause.
        }
      ];
    } else if (input instanceof Object) {
      settings = [input];
    } else {
      throw Error(`invalid input to rate: ${input}`);
    }
    for (let setting of settings) {
      const { from, to, rate: rate2 } = setting;
      const key = getConversionRateKey(from, to);
      this.#conversionRates.set(key, rate2);
    }
    return this;
  }
  /* ---------------------------------
   * User facing functions (chainable, im-mutate)
   * ---------------------------------*/
  to(to, rate) {
    this.#throwCurrencyNotSetIfNotSet();
    if (typeof rate === "number" || typeof rate === "string" && !this.hasConversionRate(to)) {
      this.rate(to, rate);
    } else {
      rate = this.getConversionRate(this.#currency, to);
    }
    const preciseNumber = this.#preciseNumber.mul(rate);
    return this.#copySelf(preciseNumber, to);
  }
  /* ---------------------------------
   * User facing functions (chainable, operations)
   * ---------------------------------*/
  add(value, currency, rate) {
    const { lhs, rhs } = this.#convertInput(value, currency, rate);
    const outPreciseNumber = lhs.add(rhs);
    return this.#copySelf(outPreciseNumber);
  }
  sub(value, currency, rate) {
    const { lhs, rhs } = this.#convertInput(value, currency, rate);
    const outPreciseNumber = lhs.sub(rhs);
    return this.#copySelf(outPreciseNumber);
  }
  mul(value, currency, rate) {
    const { lhs, rhs } = this.#convertInput(value, currency, rate);
    const outPreciseNumber = lhs.mul(rhs);
    return this.#copySelf(outPreciseNumber);
  }
  div(value, currency, rate) {
    const { lhs, rhs } = this.#convertInput(value, currency, rate);
    const outPreciseNumber = lhs.div(rhs);
    return this.#copySelf(outPreciseNumber);
  }
  /* ---------------------------------
   * User facing functions (chainable, other calcs)
   * ---------------------------------*/
  percent(value) {
    return this.#copySelf(this.#preciseNumber.mul(value / 100));
  }
  split(values, round) {
    round ??= this.display;
    let percents = [];
    if (typeof values === "number") {
      const n = values;
      percents = Array(n - 1).fill(100 / n).map(
        (v) => new PreciseNumber(v, this.#preciseNumber.precision).clip(
          round ?? DEF_DISP
        ).float
      );
      percents.push(100 - percents.reduce((a, b) => a + b));
    } else if (values instanceof Array) {
      percents = values;
    }
    const isFull = percents.map((v) => new PreciseNumber(v)).reduce((a, b) => a.add(b)).float === 100;
    const final = isFull ? percents.length - 1 : percents.length;
    const splits = percents.slice(0, final).map((v) => {
      const rounded = this.#preciseNumber.mul(v / 100).round(round ?? DEF_DISP);
      return this.#copySelf(rounded);
    });
    if (isFull) {
      const sum = splits.reduce((a, b) => a.add(b)).round(round);
      const finalMoney = this.#copySelf(this.round(round)).sub(sum);
      splits.push(finalMoney);
    }
    return splits;
  }
  abs() {
    if (this.lt(0)) {
      return this.mul(-1);
    }
    return this.copy();
  }
  neg() {
    return this.mul(-1);
  }
  clip(to) {
    to ??= this.display;
    return this.#copySelf(this.#preciseNumber.clip(to), this.#currency);
  }
  copy() {
    return this.#copySelf(this.#preciseNumber.copy(), this.#currency);
  }
  /* ---------------------------------
   * User facing functions (non-chainable, comparisons)
   * ---------------------------------*/
  eq(value, currency, rate) {
    const { lhs, rhs } = this.#convertInput(value, currency, rate);
    return lhs.eq(rhs);
  }
  neq(value, currency, rate) {
    const { lhs, rhs } = this.#convertInput(value, currency, rate);
    return !lhs.eq(rhs);
  }
  gt(value, currency, rate) {
    const { lhs, rhs } = this.#convertInput(value, currency, rate);
    return lhs.gt(rhs);
  }
  lt(value, currency, rate) {
    const { lhs, rhs } = this.#convertInput(value, currency, rate);
    return lhs.lt(rhs);
  }
  gte(value, currency, rate) {
    const { lhs, rhs } = this.#convertInput(value, currency, rate);
    return lhs.gte(rhs);
  }
  lte(value, currency, rate) {
    const { lhs, rhs } = this.#convertInput(value, currency, rate);
    return lhs.lte(rhs);
  }
  /* ---------------------------------
   * User facing functions (non-chainable, checks)
   * ---------------------------------*/
  isPositive() {
    return this.#preciseNumber.integer > 0n;
  }
  isNegative() {
    return this.#preciseNumber.integer < 0n;
  }
  isZero() {
    return this.#preciseNumber.integer === 0n;
  }
  /* ---------------------------------
   * User facing functions (non chainable)
   * ---------------------------------*/
  getCurrency() {
    return this.#currency;
  }
  getConversionRate(from, to) {
    let key = getConversionRateKey(from, to);
    let value = this.#conversionRates.get(key);
    if (!value) {
      key = getConversionRateKey(to, from);
      value = this.#conversionRates.get(key);
      if (value && typeof value === "string") {
        value = 1 / parseFloat(value);
      } else if (value && typeof value === "number") {
        value = 1 / value;
      }
    }
    if (!value) {
      throw Error(`please set the conversion rate for ${from} to ${to}`);
    }
    return value;
  }
  hasConversionRate(to) {
    let key = getConversionRateKey(this.getCurrency(), to);
    let keyInverse = getConversionRateKey(to, this.getCurrency());
    return this.#conversionRates.has(key) || this.#conversionRates.has(keyInverse);
  }
  /* ---------------------------------
   * User facing functions (display)
   * ---------------------------------*/
  round(to) {
    to ??= this.display;
    return this.#preciseNumber.round(to);
  }
  toString() {
    return this.#preciseNumber.toString();
  }
  toJSON() {
    return this.#preciseNumber.toJSON();
  }
  valueOf() {
    return this.#preciseNumber.valueOf();
  }
};

// index.ts
function p(value = 0, precision = 6) {
  return new PreciseNumber(value, precision);
}
function pesa(value = 0, options = {}) {
  if (typeof options === "string") {
    options = { currency: options };
  }
  return new Money(value, options);
}
function getPreciseNumberMaker(precision = DEF_PREC) {
  return function(value, innerPrecision) {
    return p(value, innerPrecision ?? precision);
  };
}
function getMoneyMaker(options = {}) {
  return function(value, innerOptions) {
    return pesa(value, innerOptions ?? options);
  };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  Money,
  PreciseNumber,
  getMoneyMaker,
  getPreciseNumberMaker,
  p,
  pesa
});
