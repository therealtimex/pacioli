import PreciseNumber from './preciseNumber';
declare type Input = PreciseNumber | bigint | number | string;
declare type ArithmeticInput = Money | number | string;
declare type Rate = string | number;
declare type ConversionRateMap = Map<string, Rate>;
declare type Wrapper = (m: Money) => Money;
interface RateSetting {
    from: string;
    to: string;
    rate: Rate;
}
export interface Options {
    bankersRounding?: boolean;
    precision?: number;
    currency?: string;
    display?: number;
    rates?: RateSetting | RateSetting[];
    wrapper?: Wrapper;
}
export default class Money {
    #private;
    display: number;
    constructor(amount: Input, options?: Options);
    get float(): number;
    get options(): Options;
    get preciseNumber(): PreciseNumber;
    get internal(): {
        bigint: bigint;
        precision: number;
    };
    get conversionRates(): Map<string, Rate>;
    get store(): string;
    _setConversionRates(rates: ConversionRateMap): void;
    currency(value: string): this;
    rate(input: string | RateSetting | RateSetting[], rate?: Rate): this;
    to(to: string, rate?: Rate): Money;
    add(value: ArithmeticInput, currency?: string, rate?: number): Money;
    sub(value: ArithmeticInput, currency?: string, rate?: number): Money;
    mul(value: ArithmeticInput, currency?: string, rate?: number): Money;
    div(value: ArithmeticInput, currency?: string, rate?: number): Money;
    percent(value: number): Money;
    split(values: number | number[], round?: number): Money[];
    abs(): Money;
    neg(): Money;
    clip(to?: number): Money;
    copy(): Money;
    eq(value: ArithmeticInput, currency?: string, rate?: number): boolean;
    neq(value: ArithmeticInput, currency?: string, rate?: number): boolean;
    gt(value: ArithmeticInput, currency?: string, rate?: number): boolean;
    lt(value: ArithmeticInput, currency?: string, rate?: number): boolean;
    gte(value: ArithmeticInput, currency?: string, rate?: number): boolean;
    lte(value: ArithmeticInput, currency?: string, rate?: number): boolean;
    isPositive(): boolean;
    isNegative(): boolean;
    isZero(): boolean;
    getCurrency(): string;
    getConversionRate(from: string, to: string): Rate;
    hasConversionRate(to: string): boolean;
    round(to?: number): string;
    toString(): string;
    toJSON(): string;
    valueOf(): bigint;
}
export {};
