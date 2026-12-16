import { NextResponse } from "next/server";
import { getAuthorizedPixAdminClient } from "@/lib/pix-admin";
import {
  formatPixAmount,
  generateStaticPixCode,
  parsePixAmountToCents,
  parsePixReceiverSettings,
} from "@/lib/pix";

export async function POST(request: Request) {
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return NextResponse.json({ success: false, message: "Confira os dados informados." }, { status: 400 });
  }

  const supabase = await getAuthorizedPixAdminClient();
  if (!supabase) {
    return NextResponse.json({ success: false, message: "Acesso administrativo necessário." }, { status: 401 });
  }

  const raw = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const parsedSettings = parsePixReceiverSettings(raw.settings);
  if (!parsedSettings.success) {
    return NextResponse.json({ success: false, message: parsedSettings.message }, { status: 400 });
  }

  const amountCents = parsePixAmountToCents(raw.amount);
  if (amountCents === null) {
    return NextResponse.json({ success: false, message: "Informe um valor positivo com até duas casas decimais." }, { status: 400 });
  }

  try {
    return NextResponse.json({
      success: true,
      message: "Prévia Pix gerada. Ela não confirma pagamento.",
      code: generateStaticPixCode(parsedSettings.settings, amountCents),
      amountCents,
      formattedAmount: formatPixAmount(amountCents),
    });
  } catch {
    return NextResponse.json({
      success: false,
      message: "Não foi possível gerar a prévia. Confira os dados do recebedor.",
    }, { status: 503 });
  }
}
