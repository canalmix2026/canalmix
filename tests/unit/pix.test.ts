import assert from "node:assert/strict";
import test from "node:test";
import {
  crc16Ccitt,
  generateStaticPixCode,
  getPixKeyType,
  normalizePixDisplayText,
  parsePixAmountToCents,
  parsePixReceiverSettings,
  parsePixSettingsForAdmin,
} from "../../src/lib/pix";

function parseTlv(payload: string) {
  const fields = new Map<string, string>();
  let offset = 0;
  while (offset < payload.length) {
    const tag = payload.slice(offset, offset + 2);
    const length = Number(payload.slice(offset + 2, offset + 4));
    const valueStart = offset + 4;
    const value = payload.slice(valueStart, valueStart + length);
    assert.equal(value.length, length, `campo ${tag} declara o tamanho corretamente`);
    fields.set(tag, value);
    offset = valueStart + length;
  }
  return fields;
}

test("BR Code estático inclui campos Pix, cidade real e CRC calculado sobre a sequência final", () => {
  const code = generateStaticPixCode({
    pixKey: "52998224725",
    receiverName: "CanalMix",
    receiverCity: "São Paulo - SP",
  }, 1550);
  const payloadWithCrcTag = code.slice(0, -4);
  const fields = parseTlv(payloadWithCrcTag.slice(0, -4));
  const merchant = parseTlv(fields.get("26") ?? "");
  const extra = parseTlv(fields.get("62") ?? "");

  assert.equal(fields.get("00"), "01");
  assert.equal(merchant.get("00"), "br.gov.bcb.pix");
  assert.equal(merchant.get("01"), "52998224725");
  assert.equal(fields.get("52"), "0000");
  assert.equal(fields.get("53"), "986");
  assert.equal(fields.get("54"), "15.50");
  assert.equal(fields.get("58"), "BR");
  assert.equal(fields.get("59"), "CANALMIX");
  assert.equal(fields.get("60"), "SAO PAULO - SP");
  assert.equal(extra.get("05"), "***");
  assert.equal(payloadWithCrcTag.slice(-4), "6304");
  assert.equal(code.slice(-4), crc16Ccitt(payloadWithCrcTag));
  assert.equal(/[\r\n]/.test(code), false);
  assert.equal(/^\s|\s$/.test(code), false);
});

test("CRC16 coincide com o BR Code estático oficial do Banco Central", () => {
  const officialPayload = "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304";
  assert.equal(crc16Ccitt(officialPayload), "1D3D");
});

test("chaves Pix seguem os formatos e verificadores publicados para o DICT", () => {
  assert.equal(getPixKeyType("52998224725"), "CPF");
  assert.equal(getPixKeyType("52998224724"), null);
  assert.equal(getPixKeyType("00038166000105"), "CNPJ");
  assert.equal(getPixKeyType("12ABC34501DE35"), "CNPJ");
  assert.equal(getPixKeyType("12ABC34501DE36"), null);
  assert.equal(getPixKeyType("fulano_da_silva.recebedor@example.com"), "e-mail");
  assert.equal(getPixKeyType("Fulano@example.com"), null);
  assert.equal(getPixKeyType("+5561912345678"), "telefone");
  assert.equal(getPixKeyType("61912345678"), null);
  assert.equal(getPixKeyType("123e4567-e12b-12d1-a456-426655440000"), "aleatória");
  assert.equal(getPixKeyType("key"), null);
});

test("chave e template Merchant Account respeitam o limite BR Code de 99 caracteres", () => {
  const maxLengthEmail = `${"a".repeat(64)}@${"b1234567"}.com`;
  assert.equal(maxLengthEmail.length, 77);
  const code = generateStaticPixCode({
    pixKey: maxLengthEmail,
    receiverName: "Recebedor",
    receiverCity: "SAO PAULO",
  }, 1000);
  const fields = parseTlv(code.slice(0, -8));
  assert.equal(fields.get("26")?.length, 99);
  assert.equal(parseTlv(fields.get("26") ?? "").get("01"), maxLengthEmail);
});

test("cidade e chave são obrigatórias para criar um código pagável", () => {
  assert.equal(parsePixReceiverSettings({
    pixKey: "52998224725",
    receiverName: "CanalMix",
  }).success, false);
  assert.throws(() => generateStaticPixCode({
    pixKey: "52998224725",
    receiverName: "CanalMix",
    receiverCity: "",
  }, 1000));
  assert.equal(parsePixReceiverSettings({
    pixKey: "11111111111",
    receiverName: "CanalMix",
    receiverCity: "SAO PAULO",
  }).success, false);
  assert.equal(parsePixReceiverSettings({
    pixKey: "52998224725",
    receiverName: "CanalMix",
    receiverCity: "Cidade com nome muito extenso",
  }).success, false);
});

test("valores monetários mantêm centavos sem arredondamento binário", () => {
  assert.equal(parsePixAmountToCents("10"), 1000);
  assert.equal(parsePixAmountToCents("20,00"), 2000);
  assert.equal(parsePixAmountToCents("30.00"), 3000);
  assert.equal(parsePixAmountToCents("10,00"), 1000);
  assert.equal(parsePixAmountToCents("15,50"), 1550);
  assert.equal(parsePixAmountToCents("0"), null);
  assert.equal(parsePixAmountToCents("-1,00"), null);
  assert.equal(parsePixAmountToCents("1,999"), null);
  assert.equal(parsePixAmountToCents(15.5), null);
  assert.equal(parsePixAmountToCents("99999999999"), null);

  const pix = { pixKey: "52998224725", receiverName: "CanalMix", receiverCity: "SAO PAULO" };
  const tenReais = parseTlv(generateStaticPixCode(pix, 1000).slice(0, -8));
  const fifteenFifty = parseTlv(generateStaticPixCode(pix, 1550).slice(0, -8));
  assert.equal(tenReais.get("54"), "10.00");
  assert.equal(fifteenFifty.get("54"), "15.50");
});

test("dados de exibição são normalizados em texto ASCII para o BR Code", () => {
  assert.equal(normalizePixDisplayText("São Paulo - SP"), "SAO PAULO - SP");
});

test("admin mantém três valores configuráveis e exige cidade real para ativar", () => {
  assert.deepEqual(parsePixSettingsForAdmin({
    pixKey: "",
    receiverName: "",
    receiverCity: "",
    isActive: false,
    presetAmounts: ["10,00", "20,00", "15,50"],
  }), {
    success: true,
    settings: {
      pixKey: "",
      receiverName: "",
      receiverCity: "",
      isActive: false,
      presetAmountsCents: [1000, 2000, 1550],
    },
  });
  assert.equal(parsePixSettingsForAdmin({
    pixKey: "52998224725",
    receiverName: "CanalMix",
    receiverCity: "",
    isActive: true,
    presetAmounts: ["10", "20", "30"],
  }).success, false);
  assert.equal(parsePixSettingsForAdmin({
    pixKey: "",
    receiverName: "",
    receiverCity: "",
    isActive: false,
    presetAmounts: ["10", "0", "30"],
  }).success, false);
});
