import sqlite3

from fastapi import APIRouter, HTTPException, Request, Response

from .database import connect
from .schemas import AccountInput, LoginInput
from .security import clean_email, create_session, password_hash, password_matches, signed_in_user

router = APIRouter()


@router.post("/api/register", status_code=201)
def register(data: AccountInput, response: Response):
    email = clean_email(data.email)
    with connect() as db:
        try:
            result = db.execute(
                "INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)",
                (data.name, email, password_hash(data.password)),
            )
        except sqlite3.IntegrityError:
            raise HTTPException(status_code=409, detail="An account with this email already exists")
        user_id = result.lastrowid
        create_session(db, response, user_id)
    return {"id": user_id, "name": data.name, "email": email}


@router.post("/api/login")
def login(data: LoginInput, response: Response):
    email = clean_email(data.email)
    with connect() as db:
        user = db.execute(
            "SELECT id, name, email, password_hash FROM users WHERE email = ?",
            (email,),
        ).fetchone()
        if user is None or not password_matches(data.password, user["password_hash"]):
            raise HTTPException(status_code=401, detail="Email or password is incorrect")
        create_session(db, response, user["id"])
    return {"id": user["id"], "name": user["name"], "email": user["email"]}


@router.post("/api/logout", status_code=204)
def logout(request: Request, response: Response):
    token = request.cookies.get("taskcraft_session")
    if token:
        with connect() as db:
            db.execute("DELETE FROM sessions WHERE token = ?", (token,))
    response.delete_cookie("taskcraft_session", httponly=True, samesite="lax")


@router.get("/api/me")
def me(request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        return {"id": user["id"], "name": user["name"], "email": user["email"]}
