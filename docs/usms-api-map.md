# USMS 2.8 interoperability map

Derived locally from the supplied `com.companyname.usms2_2.8.xapk`, extracted `USMSMaui.dll` and `banditoth.MAUI.DeviceId.dll`. No USMS endpoint was contacted and no account credentials were used. These are observed client behaviors, not a guarantee of current server behavior.

## Transport and encryption

Base: `https://www.usms.com.bn/SmartMeterMobileApi/api/`. All operations below are HTTP POST with UTF-8 `application/json`; app timeouts are generally 30 seconds. HTTPS certificate validation must remain enabled.

Define `E(text)` as base64 of AES-256-CBC encryption of UTF-8 text, PKCS#7 padding, using UTF-8 key `<set as USMS_AES_KEY; kept out of the repository>` and sixteen zero IV bytes. The key is 32 ASCII bytes, **not** a hex-decoded 16-byte key. This reproduces `USMS2.Data.EncryptTest.AESEncryptString` (method token `0x060010b1`; IL text line 237205). .NET defaults supply CBC and PKCS#7.

For a protected read, first POST `ApiReg` with:

```json
{"DeviceID":"<device-id>","ApiName":"E(registration-name)","AppVersion":"2.8"}
```

Require response `Status` equal to `success` ignoring case and a nonempty `RefNo`. Then use `Authorization: Token E(device-id + ":" + RefNo)` for the corresponding read. `ApiReg` itself has no authorization header. Responses also model `message`, `ShowPopup`, `ForceUpdate`, and `PopupMsg`; honor a server force-update/error instead of silently bypassing it. Registration names are **not always endpoint names**.

`DeviceID` in the Android app is `Settings.Secure.GetString(ContentResolver, "android_id")`, confirmed in the bundled DeviceId provider. A separate web installation can generate a stable random identifier, but server acceptance of that identifier has not been tested. Do not claim it is the original Android ID.

Evidence: `USMS.TestToLive..ctor` token `0x060000b4` (line 25623); `EncryptAPIFunction.<EncryptAPI>d__12.MoveNext` token `0x060000ab` (line 25363); `EncryptTest.<TestEncryption>d__54.MoveNext` token `0x060010cf` (line 239331).

## Residential login and session

The actual residential login method is `<Login>d__65.MoveNext`, token `0x060005c6`, beginning IL text line 180209. In order:

1. `IsAlreadyRegister`: `{ "IC": E(ic), "CustomerType": "R" }`. Require `Status: success`.
2. `ValidUsernamePass`: `{ "IC": E(ic), "Pass": E(password), "CustomerType": "R" }`. Require `Status: success`. Response includes `SelfcareID` and `message`.
3. Register `AccHierarchy` with `ApiReg` as above.
4. `GetMainSelfcareID`: `{ "IC": E(ic), "CustomerType": "R" }`. Response has `Status` and `SelfcareID`. The original app uses this returned main selfcare ID for the next call, rather than assuming the validation response ID is equivalent.
5. `UpdSession`: `{ "SelfcareID": E(String(selfcareId)), "SessionType": E("Login") }`. Response `{ "Status": "success", "sessionId": "...", "message": "..." }`.
6. Read `AccHierarchy` using the token from step 3 with `{ "idNumber": E(ic), "AppVersion": "2.8" }`.

Steps 1, 2, 4 and 5 do not add a Token header in their client implementations. `UpdSession` establishes an upstream login session and can affect session state; it belongs only in the explicit user login flow. The original login has error/lock handling; do not automatically retry bad passwords.

Before requesting reports, the original app calls `ChkSession` with `{ "SelfcareID": E(String(selfcareId)), "SessionID": E(sessionId) }`, without a Token header. It expects `Status: success`; response also contains `message`. Expired/failed sessions should require sign-in. Never use successful `ApiReg` as proof that a user authenticated.

Evidence: `ValidateUserAPI.<ValidateUser>d__9.MoveNext` token `0x0600154c` (line 258032); `GetSelfcare` token `0x06000193`; `EncryptTest.<UpdSession>d__53.MoveNext` token `0x060010d5` (line 239991); `ChkSession` token `0x060010c1` (line 237725).

## Read-only endpoints

| Endpoint | ApiReg registration name | Body fields |
|---|---|---|
| `AccHierarchy` | `AccHierarchy` | `idNumber: E(ic)`, `AppVersion: "2.8"` |
| `GetMeterDetails` | `MeterDetails` | `MeterNo: E(meterNumber)` |
| `ConsumptionHistory` | `ConsumptionHis` | `MeterNo: E(meterNumber)`, `StartDate: "YYYY-MM-DD"`, `EndDate: "YYYY-MM-DD"` |
| `MonthlyConsumptionHistory` | `MonthlyConsumptionHis` | same fields and date format as above |

Dates are plaintext; only the meter number is encrypted in the consumption body. The .NET `Meters` request class also has nullable `MeterType`, `Name`, `ICNumber`, and numeric `MeterId` defaulting to 0; the observed protected client only assigns `MeterNo`. If strict parity is needed these defaults can be included.

### Account hierarchy

`AccHierarchy` deserializes to:

```ts
{
  status: string;
  result: Account[];
}
interface Account {
  id: number; name: string; applicantType: string;
  email: string; phoneNumber: string; contactno: string;
  icNumber: string; levelName: string; status: string;
  childs: Account[];
  usmsMeters: Meter[];
  custCode: string;
}
interface Meter {
  id: number; meterNumber: string; meterType: string; status: string;
  activeDate: string; deactivateDate: string;
  address: string; district: string; postCode: string;
  mukim: string; kampong: string;
  paymentResponsible: object;
}
```

This is an implementation-relevant subset. Walk both root `usmsMeters` and nested `childs[].usmsMeters` recursively, deduplicate meter numbers, and retain only the authenticated user's returned hierarchy. The original app has master-account (`ma`) and subaccount (`sa`) branches. Do not let a browser supply an arbitrary meter number to the upstream bridge; enforce membership in that authenticated hierarchy.

### Meter status, balance and remaining units

`GetMeterDetails` returns:

```ts
{
  status: string;
  reasonCode: string | null;
  result: {
    meterId: string; meterStatus: string; customerId: string;
    currentBalance: string | null;
    meterType: string; customerType: string; meterPhase: string;
    currentUnits: number;
    lastUpdated: string | null;
    lastReadingEventTime: string | null;
    minimumTopupRange: string; minimumRechargeValue: string;
    initialLoan: string;
    debtDetailVM: object;
  }
}
```

`currentUnits` means **remaining prepaid units**, not consumption. Display it separately from used units. Original app uses kWh for electricity and m³ for water, and displays meter reading freshness from `lastReadingEventTime`/`lastUpdated`. Strings/numbers should be normalized defensively, retaining null as unavailable.

Evidence: response models `t_meter_list` and `MeterResult`, tokens `0x0600138f` onward; protected request `TestGetMeters` token `0x060010d1`; concrete request construction in `<TestGetMeter>d__109.MoveNext` token `0x06000ae5` (around IL text 217325).

### Daily/hourly consumption

`ConsumptionHistory` returns:

```ts
{
  status: string;
  errorCode: string | null;
  reasonCode: string | null;
  result: Array<{
    transactionType: string;
    meterNumber: string;
    transactionDateTime: string;
    meterType: string;
    transactionId: string;
    cumulativeMeterReadingValue: number;
    monetaryCost: number;
    daInfos: Array<{ daId: string; daValue: string | null; eventTime: string }>;
  }>;
}
```

The original implementation tests that `errorCode` is absent/null before processing `result`. It takes **`daInfos[0].daValue`** as the usage amount and **`daInfos[0].eventTime`** as the reading time; it does not sum every daInfo entry. `cumulativeMeterReadingValue` is a cumulative reading and must not be summed as usage.

Electricity data appears interval-ending: the hourly display uses `eventTime.Hour - 1`, and midnight readings are associated with the preceding day in the daily aggregation. Water handling uses the event date directly and deduplicates repeated event timestamps. Daily app logic contains many edge cases and truncates values to three decimals; retain raw precision in a new app, show missing data as missing, and mark aggregation as provisional until compared against real account responses. Do not silently represent missing intervals as zero consumption. Preserve raw server timestamps rather than applying the server host timezone.

The daily UI limits date spans to about one month; hourly queries use the same date for start and end. Daily fetching sometimes extends the request end date by one day to capture the next midnight boundary. End-date inclusivity and exact midnight behavior require live comparison. Do not fetch many months of raw intervals in one call.

Evidence: `GetConsumptionDaily.<RefreshDataAsync>d__30.MoveNext`, token `0x0600108a` (line 232932); request construction `<TestConsumptionAPI>d__215.MoveNext` token `0x06000a1b`; hourly `<TestConsumptionAPI4>d__218.MoveNext` token `0x06000a19`; response models `t_daily_history`, `Result2`, `DaInfos` near line 252480.

### Monthly consumption

`MonthlyConsumptionHistory` returns:

```ts
{
  status: string;
  errorCode: string | null;
  reasonCode: string | null;
  result: {
    meterNumber: string;
    msisdn: number;
    meterType: string;
    data: Array<{ month: string; consumption: number; monetaryCost: number }>;
  };
}
```

`month` is deserialized as a DateTime in the original app. `consumption` and `monetaryCost` are decimals. Prefer this authoritative aggregate for monthly totals. The app limits requests to six months. Original date construction has February/leap-year and year-crossing weaknesses; construct real calendar month boundaries and compare full year-month values in a replacement.

Evidence: `GetConsumptionMonthly.<RefreshDataAsync>d__22.MoveNext` token `0x0600109f` (line 236231); `<TestConsumptionAPI2>d__216.MoveNext` token `0x06000a15`; models `t_monthly_history`, `Result4`, `MeterData` near line 253870.

## Integration limits and application boundary

- This map was recovered from bundled code. No live response or successful login has been observed.
- Server acceptance of a web installation ID, current accepted app version, response status spelling beyond modeled fields, throttling, and date/time edge cases remain unverified.
- Keep the AES compatibility layer and upstream traffic server-side. Use a separate modern authenticated-encryption key for the new app's session cookie; never reuse the extracted compatibility key for new app security.
- Passwords are needed only during the explicit sign-in request. Do not store them in browser storage, logs, or cookies. Store only the upstream session ID, main selfcare ID, device identifier, and minimal account identity needed to retrieve the user's allowed meters.
- Require a valid authenticated session and allowlisted meter membership before every history or meter request. Do not expose the legacy API as an arbitrary endpoint/body proxy.
- Show demo/imported/live states honestly. A prepared connector is not a verified live integration.
- No top-up, credit transfer, account update, password reset, meter control, or payment call is needed for this monitoring app.
