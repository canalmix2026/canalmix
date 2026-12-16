export type PixReceiverSettings = {
  pixKey: string;
  receiverName: string;
  receiverCity: string;
};

export type PixDonationSettings = PixReceiverSettings & {
  isActive: boolean;
  presetAmountsCents: [number, number, number];
};

export type ParsedPixSettings = {
  success: true;
  settings: PixReceiverSettings;
} | {
  success: false;
  message: string;
};

export type PixKeyType = "CPF" | "CNPJ" | "e-mail" | "telefone" | "aleatória";

const MAX_PIX_AMOUNT_CENTS = 999_999_999_999;
const PIX_EMAIL_PATTERN = /^[a-z0-9.!#$'*+\/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
const PIX_RANDOM_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function normalizePixDisplayText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 .\-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isValidCpf(value: string) {
  if (!/^\d{11}$/.test(value) || /^(\d)\1{10}$/.test(value)) return false;

  const calculateDigit = (source: string, length: number) => {
    const remainder = source
      .slice(0, length)
      .split("")
      .reduce((sum, digit, index) => sum + Number(digit) * (length + 1 - index), 0) % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };

  return Number(value[9]) === calculateDigit(value, 9) &&
    Number(value[10]) === calculateDigit(value, 10);
}

function isValidCnpj(value: string) {
  if (!/^[A-Z0-9]{12}\d{2}$/.test(value)) return false;

  const calculateDigit = (source: string, weights: number[]) => {
    const total = source.split("").reduce(
      (sum, character, index) => sum + (character.charCodeAt(0) - 48) * weights[index],
      0,
    );
    const remainder = total % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };

  const base = value.slice(0, 12);
  const firstDigit = calculateDigit(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const secondDigit = calculateDigit(`${base}${firstDigit}`, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return Number(value[12]) === firstDigit && Number(value[13]) === secondDigit;
}

export function getPixKeyType(value: string): PixKeyType | null {
  if (isValidCpf(value)) return "CPF";
  if (isValidCnpj(value)) return "CNPJ";
  if (value.length <= 77 && PIX_EMAIL_PATTERN.test(value)) return "e-mail";
  if (/^\+55[1-9]\d(?:[2-9]\d{7}|9\d{8})$/.test(value)) return "telefone";
  if (PIX_RANDOM_KEY_PATTERN.test(value)) return "aleatória";
  return null;
}

export function parsePixReceiverSettings(value: unknown): ParsedPixSettings {
  if (!value || typeof value !== "object") {
    return { success: false, message: "Confira os dados do recebedor." };
  }

  const raw = value as Record<string, unknown>;
  const pixKey = typeof raw.pixKey === "string" ? raw.pixKey.trim() : "";
  const receiverNameInput = typeof raw.receiverName === "string" ? raw.receiverName.trim() : "";
  const receiverCityInput = typeof raw.receiverCity === "string" ? raw.receiverCity.trim() : "";
  const receiverName = normalizePixDisplayText(receiverNameInput);
  const receiverCity = normalizePixDisplayText(receiverCityInput);

  if (!getPixKeyType(pixKey)) {
    return { success: false, message: "Informe uma chave Pix válida no formato cadastrado no DICT." };
  }
  if (!receiverName || receiverName.length > 25) {
    return { success: false, message: "O nome do recebedor deve ter de 1 a 25 caracteres." };
  }
  if (!receiverCity || receiverCity.length > 15) {
    return { success: false, message: "Informe a cidade real do recebedor, com até 15 caracteres." };
  }

  return { success: true, settings: { pixKey, receiverName, receiverCity } };
}

export function parsePixAmountToCents(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(",", ".");
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(normalized);
  if (!match) return null;

  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? "").padEnd(2, "0"));
  const cents = whole * 100 + fraction;
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > MAX_PIX_AMOUNT_CENTS) {
    return null;
  }
  return cents;
}

export function parsePixSettingsForAdmin(value: unknown): {
  success: true;
  settings: PixDonationSettings;
} | {
  success: false;
  message: string;
} {
  if (!value || typeof value !== "object") {
    return { success: false, message: "Confira os dados do recebedor." };
  }

  const raw = value as Record<string, unknown>;
  const pixKey = typeof raw.pixKey === "string" ? raw.pixKey.trim() : "";
  const receiverNameInput = typeof raw.receiverName === "string" ? raw.receiverName.trim() : "";
  const receiverCityInput = typeof raw.receiverCity === "string" ? raw.receiverCity.trim() : "";
  const receiverName = normalizePixDisplayText(receiverNameInput);
  const receiverCity = normalizePixDisplayText(receiverCityInput);
  const presetInputs = Array.isArray(raw.presetAmounts) ? raw.presetAmounts : [];
  const presetAmountsCents = presetInputs.map(parsePixAmountToCents);

  if (typeof raw.isActive !== "boolean") {
    return { success: false, message: "Informe se as doações Pix estão ativas." };
  }
  if (pixKey && !getPixKeyType(pixKey)) {
    return { success: false, message: "A chave Pix não corresponde a um formato válido do DICT." };
  }
  if ((receiverNameInput && !receiverName) || receiverName.length > 25) {
    return { success: false, message: "O nome do recebedor deve ter até 25 caracteres válidos." };
  }
  if ((receiverCityInput && !receiverCity) || receiverCity.length > 15) {
    return { success: false, message: "A cidade do recebedor deve ter até 15 caracteres válidos." };
  }
  if (presetInputs.length !== 3 || presetAmountsCents.some((amount) => amount === null)) {
    return { success: false, message: "Informe três valores predefinidos positivos, com até duas casas decimais." };
  }

  const isComplete = Boolean(pixKey && receiverName && receiverCity);
  if (raw.isActive && !isComplete) {
    return { success: false, message: "Para ativar o Pix, informe chave, nome e cidade reais do recebedor." };
  }

  return {
    success: true,
    settings: {
      pixKey,
      receiverName,
      receiverCity,
      isActive: raw.isActive,
      presetAmountsCents: presetAmountsCents as [number, number, number],
    },
  };
}

export function formatPixAmount(cents: number) {
  const whole = Math.floor(cents / 100);
  const fraction = String(cents % 100).padStart(2, "0");
  return `${whole}.${fraction}`;
}

function tlv(tag: string, value: string) {
  if (!/^[\x00-\x7f]*$/.test(value)) throw new Error("Campo BR Code contém caracteres inválidos.");
  const length = value.length;
  if (length > 99) throw new Error("Campo BR Code excede o limite de tamanho.");
  return `${tag}${String(length).padStart(2, "0")}${value}`;
}

export function crc16Ccitt(payload: string) {
  let crc = 0xffff;
  for (const character of payload) {
    const byte = character.charCodeAt(0);
    if (byte > 0x7f) throw new Error("BR Code Pix deve conter somente caracteres ASCII.");
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function generateStaticPixCode(settingsInput: unknown, amountCents: number) {
  const parsedSettings = parsePixReceiverSettings(settingsInput);
  if (!parsedSettings.success) throw new Error(parsedSettings.message);
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > MAX_PIX_AMOUNT_CENTS) {
    throw new Error("Informe um valor positivo para gerar o Pix.");
  }

  const settings = parsedSettings.settings;
  const amount = formatPixAmount(amountCents);
  if (amount.length > 13) throw new Error("O valor ultrapassa o limite do BR Code Pix.");

  const merchantAccount = tlv("00", "br.gov.bcb.pix") + tlv("01", settings.pixKey);
  const payloadWithCrcTag = [
    tlv("00", "01"),
    tlv("26", merchantAccount),
    tlv("52", "0000"),
    tlv("53", "986"),
    tlv("54", amount),
    tlv("58", "BR"),
    tlv("59", settings.receiverName),
    tlv("60", settings.receiverCity),
    tlv("62", tlv("05", "***")),
    "6304",
  ].join("");

  return `${payloadWithCrcTag}${crc16Ccitt(payloadWithCrcTag)}`;
}
