#!/usr/bin/env python3
"""One-shot, owner-run synthetic HaulDirect fixture creation. No service keys."""
import argparse
import datetime
import json
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

PROJECT = "hauldirect-16e5a"
FIXTURE = "test-hd-driver-robert-001"
ROOT = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents"
ID = re.compile(r"^[A-Za-z0-9_-]{1,128}$")
EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")

def wire(value):
    if isinstance(value, bool):
        return {"booleanValue": value}
    if isinstance(value, int):
        return {"integerValue": str(value)}
    return {"stringValue": value}

def build_fields(driver, operator, today):
    # No real customer, location, contact details, revenue, invoice or booking.
    return {
        "reference": "TEST-HD-DRIVER-001", "shipmentKind": "freight",
        "commodity": "TEST cartons - DO NOT DISPATCH", "freightCategory": "general",
        "freightWeightLbs": 100, "freightPieces": 1,
        "originBusiness": "TEST pickup", "originStreet": "TEST ONLY - NO PHYSICAL PICKUP",
        "originCity": "Las Vegas", "originState": "NV", "originZip": "",
        "destBusiness": "TEST delivery", "destStreet": "TEST ONLY - NO PHYSICAL DELIVERY",
        "destCity": "Henderson", "destState": "NV", "destZip": "",
        "pickupDate": (today + datetime.timedelta(days=1)).isoformat(),
        "deliveryDate": (today + datetime.timedelta(days=2)).isoformat(),
        "pickupStart": "09:00", "pickupEnd": "11:00", "deliveryStart": "12:00", "deliveryEnd": "15:00",
        "equipment": "hotshot", "vin": "", "rateCents": 0, "loadedMiles": 0, "deadheadMiles": 0,
        "truckId": "", "driverId": driver, "status": "booked",
        "signoffsJson": "{}", "testRun": "dispatch-preview", "createdBy": operator,
        "createdAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "contactName": "", "contactEmail": "", "contactPhone": "", "contactLang": "en",
        "invoiceId": "", "autoSend": False, "transportNotes": "SYNTHETIC TEST ONLY. No actual transport, invoice, or notification.",
    }

def request_json(token, path, data=None):
    req = urllib.request.Request(path, data=None if data is None else json.dumps(data).encode(),
                                 headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as res:
        return json.load(res)

def create_fixture(token, args, request=request_json):
    profile = request(token, ROOT + "/drivers/" + args.driver_document)
    f = profile.get("fields", {})
    def str_field(name):
        return f.get(name, {}).get("stringValue", "")
    if (str_field("firebaseUid") != args.driver_uid or str_field("email").strip().lower() != args.driver_email
        or str_field("emailLower").strip().lower() != args.driver_email or not str_field("name").startswith("TEST")
        or str_field("testRun") != "dispatch-preview" or f.get("active", {}).get("booleanValue") is not True):
        raise ValueError("The designated driver test profile does not match. No shipment created.")
    fields = build_fields(args.driver_document, args.operator_email, datetime.datetime.now(datetime.timezone.utc).date())
    url = ROOT + "/fleetLoads?" + urllib.parse.urlencode({"documentId": FIXTURE})
    # createDocument, not PATCH or upsert: existing ID returns 409, never overwritten.
    response = request(token, url, {"fields": {k: wire(v) for k, v in fields.items()}})
    if response.get("name", "").rsplit("/", 1)[-1] != FIXTURE:
        raise ValueError("Creation returned an unexpected document ID; verify in Firestore before retrying.")

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--driver-document", required=True)
    p.add_argument("--driver-uid", required=True)
    p.add_argument("--driver-email", required=True)
    p.add_argument("--operator-email", required=True)
    p.add_argument("--apply", action="store_true", help="Authorize create-only operation.")
    args = p.parse_args()
    args.driver_email = args.driver_email.strip().lower()
    args.operator_email = args.operator_email.strip().lower()
    if (not ID.fullmatch(args.driver_document) or args.driver_document == "owner" or not ID.fullmatch(args.driver_uid)
        or not EMAIL.fullmatch(args.driver_email) or not EMAIL.fullmatch(args.operator_email) or args.driver_email == args.operator_email):
        p.error("Use exact distinct designated test driver and operator identifiers.")
    print(f"Project: {PROJECT}; fixture: fleetLoads/{FIXTURE}; synthetic only; autoSend=False")
    if not args.apply:
        print("Dry run; nothing written. Add --apply after reviewing the exact project and fixture.")
        return
    token = subprocess.check_output(["gcloud", "auth", "print-access-token", "--quiet"], text=True).strip()
    if not token:
        raise ValueError("No Google access token. Authenticate with the owner account in Cloud Shell.")
    create_fixture(token, args)
    print("TEST SHIPMENT CREATED - " + FIXTURE)

if __name__ == "__main__":
    try:
        main()
    except urllib.error.HTTPError as error:
        print(f"Firestore request failed (HTTP {error.code}). Existing documents are never overwritten; inspect the fixture in HaulDirect.", file=sys.stderr)
        sys.exit(1)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        # No bearer token or Firestore response body is printed.
        print(f"Stopped: {error}", file=sys.stderr)
        sys.exit(1)
