import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { getAuthorizedPixAdminClient } from "@/lib/pix-admin";
import { parsePixSettingsForAdmin } from "@/lib/pix";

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

  const parsed = parsePixSettingsForAdmin(input);
  if (!parsed.success) {
    return NextResponse.json({ success: false, message: parsed.message }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("pix_donation_settings")
    .update({
      pix_key: parsed.settings.pixKey,
      receiver_name: parsed.settings.receiverName,
      receiver_city: parsed.settings.receiverCity,
      is_active: parsed.settings.isActive,
      preset_amount_1_cents: parsed.settings.presetAmountsCents[0],
      preset_amount_2_cents: parsed.settings.presetAmountsCents[1],
      preset_amount_3_cents: parsed.settings.presetAmountsCents[2],
    })
    .eq("id", true)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    console.error("Falha ao salvar as configurações Pix:", error?.code);
    return NextResponse.json({ success: false, message: "Não foi possível salvar as configurações Pix." }, { status: 500 });
  }

  revalidatePath("/", "layout");
  revalidatePath("/admin/doacoes");
  return NextResponse.json({ success: true, message: "Configurações Pix salvas." });
}
