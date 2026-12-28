export async function POST() {
  return Response.json({ error: 'Dieser Zahlungsweg wurde abgelöst.' }, { status: 410 });
}
