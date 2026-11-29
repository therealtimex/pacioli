/**
 * Printable addresses (#10, for #6): each country's postal order, empty
 * parts dropped with their separators, the country last. Synthetic
 * addresses only.
 */
import test from 'tape';
import { formatAddress } from '../addressFormat';

const cases: [string, Parameters<typeof formatAddress>[0], string[], string][] =
  [
    [
      'United States: city, state ZIP',
      {
        addressLine1: '100 Example Ave',
        addressLine2: 'Suite 2',
        city: 'Springfield',
        state: 'IL',
        postalCode: '62701',
        country: 'United States',
      },
      ['100 Example Ave', 'Suite 2', 'Springfield, IL 62701', 'United States'],
      'us',
    ],
    [
      'United States without a state: no stray comma',
      {
        addressLine1: '100 Example Ave',
        city: 'Springfield',
        postalCode: '62701',
        country: 'United States',
      },
      ['100 Example Ave', 'Springfield 62701', 'United States'],
      'us',
    ],
    [
      'India: city PIN, then state',
      {
        addressLine1: '12 Test Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001',
        country: 'India',
      },
      ['12 Test Road', 'Bengaluru 560001', 'Karnataka', 'India'],
      'in',
    ],
    [
      'Japan in Latin script: city, prefecture, then postal code',
      {
        addressLine1: '1-2-3 Sample',
        city: 'Chiyoda-ku',
        state: 'Tokyo',
        postalCode: '100-0001',
        country: 'Japan',
      },
      ['1-2-3 Sample', 'Chiyoda-ku, Tokyo', '100-0001', 'Japan'],
      'jp',
    ],
    [
      'Japan in Japanese: 〒 postal code first, prefecture and city run together',
      {
        addressLine1: '見本1-2-3',
        city: '千代田区',
        state: '東京都',
        postalCode: '100-0001',
        country: 'Japan',
      },
      ['〒100-0001', '東京都千代田区', '見本1-2-3', 'Japan'],
      'jp-local',
    ],
    [
      'Japan in Japanese without a postal code: no lone 〒',
      { addressLine1: '見本1-2-3', city: '千代田区', country: 'Japan' },
      ['千代田区', '見本1-2-3', 'Japan'],
      'jp-local',
    ],
    [
      'Korea in Latin script: street, city, province, postal code',
      {
        addressLine1: '1 Sample-ro',
        city: 'Jongno-gu',
        state: 'Seoul',
        postalCode: '03000',
        country: 'Korea, Republic of',
      },
      ['1 Sample-ro', 'Jongno-gu', 'Seoul', '03000', 'Korea, Republic of'],
      'kr',
    ],
    [
      'Korea in Hangul: province and city first, the street, then the postal code',
      {
        addressLine1: '견본로 1',
        city: '종로구',
        state: '서울특별시',
        postalCode: '03000',
        country: 'Korea, Republic of',
      },
      ['서울특별시 종로구', '견본로 1', '03000', 'Korea, Republic of'],
      'kr-local',
    ],
    [
      'Korea in Hangul without a province: no leading space',
      {
        addressLine1: '견본로 1',
        city: '종로구',
        country: 'Korea, Republic of',
      },
      ['종로구', '견본로 1', 'Korea, Republic of'],
      'kr-local',
    ],
    [
      'Vietnam: street, district, then province and postal code',
      {
        addressLine1: 'So 1 Duong Thu Nghiem',
        city: 'Quan 1',
        state: 'Ho Chi Minh',
        postalCode: '700000',
        country: 'Vietnam',
      },
      ['So 1 Duong Thu Nghiem', 'Quan 1', 'Ho Chi Minh 700000', 'Vietnam'],
      'vn',
    ],
    [
      'Germany: postal code before city',
      {
        addressLine1: 'Beispielstr. 1',
        city: 'Berlin',
        postalCode: '10115',
        country: 'Germany',
      },
      ['Beispielstr. 1', '10115 Berlin', 'Germany'],
      'de',
    ],
    [
      'United Kingdom: city and postcode on their own lines',
      {
        addressLine1: '1 Example Street',
        city: 'London',
        postalCode: 'SW1A 1AA',
        country: 'United Kingdom',
      },
      ['1 Example Street', 'London', 'SW1A 1AA', 'United Kingdom'],
      'gb',
    ],
    [
      'Brazil: city-state, the hyphen dropped without a state',
      {
        addressLine1: 'Rua Exemplo 1',
        city: 'Campinas',
        postalCode: '13010-000',
        country: 'Brazil',
      },
      ['Rua Exemplo 1', 'Campinas', '13010-000', 'Brazil'],
      'br',
    ],
    [
      'China in Latin script without a province: no leading comma',
      {
        addressLine1: '1 Sample Road',
        city: 'Beijing',
        postalCode: '100000',
        country: 'China',
      },
      ['1 Sample Road', 'Beijing', '100000', 'China'],
      'cn',
    ],
    [
      'Brazil without a city: no leading hyphen',
      {
        addressLine1: 'Rua Exemplo 1',
        state: 'SP',
        postalCode: '13010-000',
        country: 'Brazil',
      },
      ['Rua Exemplo 1', 'SP', '13010-000', 'Brazil'],
      'br',
    ],
    [
      'Another country: generic order',
      {
        addressLine1: '1 Sample Road',
        city: 'Nairobi',
        state: 'Nairobi County',
        postalCode: '00100',
        country: 'Kenya',
      },
      ['1 Sample Road', 'Nairobi', 'Nairobi County 00100', 'Kenya'],
      'default',
    ],
    [
      'blank and missing parts are dropped; spaces trimmed',
      {
        addressLine1: '  7 Other Street ',
        addressLine2: '',
        city: 'Mumbai',
        state: null,
        country: 'India',
      },
      ['7 Other Street', 'Mumbai', 'India'],
      'in',
    ],
  ];

test('formatAddress: the country order', (t) => {
  for (const [label, parts, lines, format] of cases) {
    const out = formatAddress(parts);
    t.deepEqual(out.lines, lines, label);
    t.equal(out.formatted, lines.join(', '), `${label}: one string`);
    t.equal(out.format, format, `${label}: format ${format}`);
  }
  t.end();
});
