from functools import wraps

from flask import Flask, render_template, session, redirect, url_for, flash, request, jsonify, abort
from flask_sqlalchemy import SQLAlchemy
from flask_wtf import FlaskForm
from flask_wtf.csrf import CSRFProtect
from werkzeug.security import generate_password_hash, check_password_hash
from wtforms import StringField, PasswordField, SubmitField, SelectField
from wtforms.validators import DataRequired, Length, Regexp


APP_NAME = "Your Turn, Buddy"  # change this once and it updates everywhere
DEFAULT_DISLIKE = 3  # an unrated chore counts as a 3 ("meh") toward workload; ts/common.ts uses the same
# Sticky note colors people can pick from. The first six are what the board used before colors could be
# picked (user id % 6), so anyone who hasn't chosen keeps the color they had.
NOTE_COLORS = ["#2f6fdd", "#8e44ad", "#17a2b8", "#d63384", "#4338ca", "#6c757d",
               "#ffd43b", "#8ce99a", "#ffa94d", "#99e9f2"]

app = Flask(__name__)
app.config["SECRET_KEY"] = "change-me"  # move to an environment variable later
app.config["SQLALCHEMY_DATABASE_URI"] = "sqlite:///site.db"

db = SQLAlchemy(app)
CSRFProtect(app)  # protects every POST form


# ---------- Models ----------
# Each user has a username, password hash, and role (admin or member). Each chore has a title, done status, and an assignee (user).
class User(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(20), unique=True, nullable=False)
    password_hash = db.Column(db.String(256), nullable=False)
    role = db.Column(db.String(10), nullable=False, default="member")  # "admin" or "member"
    color = db.Column(db.String(7), nullable=True)  # sticky note color, one of NOTE_COLORS

    @property
    def note_color(self):
        return self.color or NOTE_COLORS[self.id % 6]

#Each chore has a title, done status, and an assignee (user).
#I wonder if in order to make it so that members can't assign chores to other members I should add a check in the route that adds chores to make sure that the assignee is not a member if the user adding the chore is a member.
class Chore(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(100), nullable=False)
    done = db.Column(db.Boolean, default=False, nullable=False)
    assignee_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=True)
    # Whoever the chore was first given to. Members can always send it back to them.
    original_assignee_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=True)

class Preference(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    chore_id = db.Column(db.Integer, db.ForeignKey("chore.id"), nullable=False)
    dislike = db.Column(db.Integer, nullable=False)
    __table_args__ = (
        db.UniqueConstraint("user_id", "chore_id", name="unique_user_chore_preference"),
    )


# ---------- Forms ----------
class LoginForm(FlaskForm):
    username = StringField("Username", validators=[DataRequired(), Length(max=20)])
    password = PasswordField("Password", validators=[DataRequired()])
    submit = SubmitField("Log in")


class ChoreForm(FlaskForm):
    title = StringField("Chore", validators=[DataRequired(), Length(max=100)])
    assignee = SelectField("Assign to", coerce=int)
    submit = SubmitField("Add chore")


class UserForm(FlaskForm):
    username = StringField("Name", validators=[
        DataRequired(), Length(min=2, max=20),
        Regexp(r"^[A-Za-z0-9_]+$", message="Names can only use letters, numbers and _.")])
    password = PasswordField("Password", validators=[
        DataRequired(), Length(min=6, message="Passwords need at least 6 characters.")])
    role = SelectField("Role", choices=[("member", "Member"), ("admin", "Admin")], default="member")
    submit = SubmitField("Add buddy")


# ---------- Helpers ----------
@app.context_processor
def inject_globals():
    """Makes app_name available in every template."""
    return {"app_name": APP_NAME}


def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if "user_id" not in session:
            flash("Please log in to see your chores.", "warning")
            return redirect(url_for("login"))
        if db.session.get(User, session["user_id"]) is None:  # an admin removed them
            session.clear()
            flash("Your account was removed. Ask an admin if that's a mistake.", "warning")
            return redirect(url_for("login"))
        return view(*args, **kwargs)
    return wrapped


def can_change(chore):
    """Who can rename or delete a chore: admins any chore, members only their own or unassigned ones
    (the same chores they're allowed to pick up on the board)."""
    return session["role"] == "admin" or chore.assignee_id in (None, session["user_id"])


def unused_color():
    """The first sticky note color nobody has yet (or the first one, if they're all taken)."""
    taken = {u.note_color for u in User.query.all()}
    return next((c for c in NOTE_COLORS if c not in taken), NOTE_COLORS[0])


# ---------- Routes ----------
@app.route("/")
def index():
    return render_template("index.html")


@app.route("/login", methods=["GET", "POST"])
def login():
    form = LoginForm()
    if form.validate_on_submit():
        user = User.query.filter_by(username=form.username.data).first()
        if user and check_password_hash(user.password_hash, form.password.data):
            session["user_id"] = user.id
            session["username"] = user.username
            session["role"] = user.role
            return redirect(url_for("chores"))
        flash("That username and password don't match. Try again.", "danger")
    return render_template("login.html", form=form)


@app.route("/logout")
def logout():
    session.clear()
    return redirect(url_for("index"))


@app.route("/chores", methods=["GET", "POST"])
@login_required
def chores():
    form = ChoreForm()
    assignees = User.query.all() if session["role"] == "admin" else User.query.filter_by(id=session["user_id"]).all()
    form.assignee.choices = [(0, "Unassigned")] + [(u.id, u.username) for u in assignees]
    if form.validate_on_submit():
        assignee_id = form.assignee.data or None  # 0 -> None (unassigned)
        if session["role"] != "admin" and assignee_id not in (None, session["user_id"]):
            flash("Members can only assign chores to themselves.", "danger")
            return redirect(url_for("chores"))
        db.session.add(Chore(title=form.title.data, assignee_id=assignee_id,
                             original_assignee_id=assignee_id))
        db.session.commit()
        flash("Chore added!", "success")
        return redirect(url_for("chores"))
    all_chores = Chore.query.filter_by(done=False).all()
    saved = {(p.user_id, p.chore_id): p.dislike for p in Preference.query.all()}
    # a chore's color is its current assignee's rating; unassigned chores never match
    preferences = {c.id: saved[(c.assignee_id, c.id)] for c in all_chores if (c.assignee_id, c.id) in saved}
    return render_template("chores.html", form=form,
                           users=User.query.all(), chores=all_chores,
                           preferences=preferences, note_colors=NOTE_COLORS)


# ---------- Manage buddies (admin only) ----------
@app.route("/manage-buddies")
@login_required
def manage_users():
    if session["role"] != "admin":
        abort(403)
    open_chores = dict(db.session.query(Chore.assignee_id, db.func.count(Chore.id))
                       .filter(Chore.done.is_(False)).group_by(Chore.assignee_id).all())
    return render_template("manage_users.html", form=UserForm(prefix="person"),
                           users=User.query.order_by(User.id).all(), open_chores=open_chores)


@app.post("/users")
@login_required
def add_user():
    """Adds someone to the household. They get their own column on the board."""
    if session["role"] != "admin":
        abort(403)
    form = UserForm(prefix="person")
    if not form.validate_on_submit():
        for errors in form.errors.values():
            flash(errors[0], "danger")
        return redirect(url_for("manage_users"))
    name = form.username.data
    if User.query.filter(db.func.lower(User.username) == name.lower()).first():
        flash(f"There's already someone called {name}.", "danger")
        return redirect(url_for("manage_users"))
    db.session.add(User(username=name, password_hash=generate_password_hash(form.password.data),
                        role=form.role.data, color=unused_color()))
    db.session.commit()
    flash(f"Added {name}. They can log in with the password you just set.", "success")
    return redirect(url_for("manage_users"))


@app.post("/users/<int:user_id>/delete")
@login_required
def remove_user(user_id):
    """Removes someone. Their chores go back to Unassigned (nothing is deleted) and their ratings go away."""
    if session["role"] != "admin":
        abort(403)
    user = db.session.get(User, user_id)
    if user is None:
        abort(404)
    if user.id == session["user_id"]:  # also means there's always at least one admin left
        flash("You can't remove yourself.", "danger")
        return redirect(url_for("manage_users"))

    name = user.username
    open_count = Chore.query.filter_by(assignee_id=user.id, done=False).count()
    Chore.query.filter_by(assignee_id=user.id).update({"assignee_id": None})
    Chore.query.filter_by(original_assignee_id=user.id).update({"original_assignee_id": None})
    Preference.query.filter_by(user_id=user.id).delete()
    db.session.delete(user)
    db.session.commit()
    moved = f" Their {open_count} open chore{'s' if open_count != 1 else ''} went back to Unassigned." if open_count else ""
    flash(f"Removed {name}.{moved}", "success")
    return redirect(url_for("manage_users"))


@app.post("/users/<int:user_id>/password")
@login_required
def reset_user_password(user_id):
    """Lets an admin reset a user's password after re-entering their own password."""
    if session["role"] != "admin":
        abort(403)
    admin = db.session.get(User, session["user_id"])
    user = db.session.get(User, user_id)
    if user is None:
        abort(404)
    current_password = request.form.get("current_password", "")
    new_password = request.form.get("new_password", "")
    if admin is None or not check_password_hash(admin.password_hash, current_password):
        flash("Your password didn't match. The password was not changed.", "danger")
    elif len(new_password) < 6:
        flash("The new password must be at least 6 characters.", "danger")
    else:
        user.password_hash = generate_password_hash(new_password)
        db.session.commit()
        flash(f"Password reset for {user.username}.", "success")
    return redirect(url_for("manage_users"))


@app.patch("/api/users/<int:user_id>")
@login_required
def update_user(user_id):
    """Changes someone's sticky note color: your own, or anyone's if you're an admin."""
    data = request.get_json(silent=True) or {}
    user = db.session.get(User, user_id)
    if user is None:
        return jsonify(ok=False, error="No such user"), 404
    if session["role"] != "admin" and user_id != session["user_id"]:
        return jsonify(ok=False, error="Not allowed"), 403
    if data.get("color") not in NOTE_COLORS:
        return jsonify(ok=False, error="color must be one of the note colors"), 400
    user.color = data["color"]
    db.session.commit()
    return jsonify(ok=True, color=user.color)


@app.route("/mychores")
@login_required
def mychores():
    mine = (Chore.query.filter_by(assignee_id=session["user_id"])
            .order_by(Chore.done, Chore.id).all())  # unfinished first
    unassigned = Chore.query.filter_by(assignee_id=None, done=False).order_by(Chore.id).all()
    preferences = {
        preference.chore_id: preference.dislike
        for preference in Preference.query.filter_by(user_id=session["user_id"]).all()
    }
    return render_template("mychores.html", chores=mine, unassigned=unassigned, preferences=preferences)


@app.post("/chores/auto-assign")
@login_required
def auto_assign():
    """Admin only: hands out every open unassigned chore, one at a time, to whoever ends up with the
    fewest points. A chore is worth the person's dislike rating for it (3 if they haven't rated it),
    and nobody gets a chore they rated 5 unless everyone did."""
    if session["role"] != "admin":
        abort(403)
    users = User.query.order_by(User.id).all()
    ratings = {(p.user_id, p.chore_id): p.dislike for p in Preference.query.all()}
    rating = lambda user_id, chore_id: ratings.get((user_id, chore_id), DEFAULT_DISLIKE)

    open_chores = Chore.query.filter_by(done=False).order_by(Chore.id).all()
    points = {u.id: 0 for u in users}
    for chore in open_chores:
        if chore.assignee_id in points:
            points[chore.assignee_id] += rating(chore.assignee_id, chore.id)

    # Place the most-disliked chores first, while there's still the most room to put them somewhere fair.
    unassigned = [c for c in open_chores if c.assignee_id is None]
    unassigned.sort(key=lambda c: -sum(rating(u.id, c.id) for u in users))
    handed_out = []
    for chore in unassigned:
        pick = min(users, key=lambda u: (rating(u.id, chore.id) >= 5,                # avoid "hate it"
                                         points[u.id] + rating(u.id, chore.id),     # lightest load after
                                         u.id))                                      # stable tie-break
        chore.assignee_id = pick.id
        if chore.original_assignee_id is None:
            chore.original_assignee_id = pick.id
        points[pick.id] += rating(pick.id, chore.id)
        handed_out.append(f"{chore.title} → {pick.username}")
    db.session.commit()

    if handed_out:
        flash(f"Auto-assigned {len(handed_out)} chore{'s' if len(handed_out) != 1 else ''}: "
              + ", ".join(handed_out), "success")
    else:
        flash("There were no unassigned chores to hand out.", "info")
    return redirect(url_for("chores"))


@app.patch("/api/chores/<int:chore_id>")
@login_required
def move_chore(chore_id):
    """Updates a chore. Send {"assignee_id": ...} to move it, {"done": true/false} to check it off,
    and/or {"title": "..."} to rename it."""
    data = request.get_json(silent=True) or {}
    chore = db.session.get(Chore, chore_id)
    if chore is None:
        return jsonify(ok=False, error="Chore not found"), 404

    me = session["user_id"]
    is_admin = session["role"] == "admin"

    if "title" in data:  # checked before any move, so it's about who has the chore now
        title = data["title"].strip() if isinstance(data["title"], str) else ""
        if not 1 <= len(title) <= 100:
            return jsonify(ok=False, error="title must be 1 to 100 characters"), 400
        if not can_change(chore):
            return jsonify(ok=False, error="Not allowed"), 403
        chore.title = title

    if "assignee_id" in data:
        target = data["assignee_id"]  # an int user id, or None for Unassigned
        if target is not None and (isinstance(target, bool) or not isinstance(target, int)):
            return jsonify(ok=False, error="assignee_id must be a user id or null"), 400
        # Members may only assign chores to themselves; only admins can unassign or reassign elsewhere.
        if not is_admin and target != me:
            return jsonify(ok=False, error="Not allowed"), 403
        # ...and they can only take a chore that is unassigned or already theirs, never another member's.
        if not is_admin and chore.assignee_id not in (None, me):
            return jsonify(ok=False, error="Not allowed"), 403
        if target is not None and db.session.get(User, target) is None:
            return jsonify(ok=False, error="No such user"), 400
        chore.assignee_id = target
        if chore.original_assignee_id is None and target is not None:
            chore.original_assignee_id = target  # first assignment becomes the "home"
    
    if "done" in data:
        if not isinstance(data["done"], bool):
            return jsonify(ok=False, error="done must be true or false"), 400
        if not is_admin and chore.assignee_id != me:  # only the assignee (or an admin) can check it off
            return jsonify(ok=False, error="Not allowed"), 403
        chore.done = data["done"]

    preference = None
    if "assignee_id" in data and chore.assignee_id is not None:
        saved_preference = Preference.query.filter_by(
            user_id=chore.assignee_id,
            chore_id=chore.id,
        ).first()
        if saved_preference is not None:
            preference = saved_preference.dislike

    db.session.commit()
    return jsonify(ok=True, preference=preference, title=chore.title,
                original_assignee_id=chore.original_assignee_id)


@app.delete("/api/chores/<int:chore_id>")
@login_required
def delete_chore(chore_id):
    chore = db.session.get(Chore, chore_id)
    if chore is None:
        return jsonify(ok=False, error="Chore not found"), 404
    if not can_change(chore):
        return jsonify(ok=False, error="Not allowed"), 403
    Preference.query.filter_by(chore_id=chore.id).delete()  # its ratings go with it
    db.session.delete(chore)
    db.session.commit()
    return jsonify(ok=True)


@app.patch("/api/chores/<int:chore_id>/preference")
@login_required
def update_preference(chore_id):
    data = request.get_json(silent=True) or {}
    dislike = data.get("dislike")
    if isinstance(dislike, bool) or not isinstance(dislike, int) or not 1 <= dislike <= 5:
        return jsonify(ok=False, error="dislike must be an integer from 1 to 5"), 400

    chore = db.session.get(Chore, chore_id)
    if chore is None:
        return jsonify(ok=False, error="Chore not found"), 404
    # Rate your own chores, or unassigned ones so auto-assign knows what you'd rather skip.
    if chore.assignee_id not in (None, session["user_id"]):
        return jsonify(ok=False, error="Not allowed"), 403
    preference = (Preference.query.filter_by(user_id=session["user_id"], chore_id=chore_id).first()
                  or Preference(user_id=session["user_id"], chore_id=chore_id))
    preference.dislike = dislike
    db.session.add(preference)   # no-op if it already exists
    db.session.commit()
    return jsonify(ok=True, dislike=dislike)

# ---------- Setup ----------
DEMO_USERS = [
    # username, password, role, chores they start with
    ("admin", "admin123", "admin", []),
    ("sam", "member123", "member", []),
    ("alex", "member123", "member", ["Clean the bathroom", "Water the plants"]),
    ("jordan", "member123", "member", ["Mow the lawn", "Cook dinner on Friday"]),
]
UNASSIGNED_CHORES = ["Wash the dishes", "Vacuum the living room", "Do the laundry", "Take out the trash"]

def add_missing_columns():
    """create_all() won't alter an existing table, so add newer columns to an old site.db by hand (SQLite)."""
    columns = [row[1] for row in db.session.execute(db.text("PRAGMA table_info(chore)"))]
    if "original_assignee_id" not in columns:
        db.session.execute(db.text(
            "ALTER TABLE chore ADD COLUMN original_assignee_id INTEGER REFERENCES user(id)"))
        db.session.execute(db.text("UPDATE chore SET original_assignee_id = assignee_id"))
        db.session.commit()
    user_columns = [row[1] for row in db.session.execute(db.text("PRAGMA table_info(user)"))]
    if "color" not in user_columns:
        db.session.execute(db.text("ALTER TABLE user ADD COLUMN color VARCHAR(7)"))
        db.session.commit()

def seed_database():
    """Creates tables and adds any missing demo users, so new ones also show up in an existing site.db."""
    db.create_all()
    add_missing_columns()
    first_run = User.query.first() is None
    for username, password, role, chores in DEMO_USERS:
        if User.query.filter_by(username=username).first():
            continue
        user = User(username=username, password_hash=generate_password_hash(password), role=role)
        db.session.add(user)
        db.session.flush()
        db.session.add_all([
            Chore(title=title, assignee_id=user.id, original_assignee_id=user.id)
            for title in chores
        ])
    if first_run:
        db.session.add_all([Chore(title=title) for title in UNASSIGNED_CHORES])
    db.session.commit()


with app.app_context():
    seed_database()

if __name__ == "__main__":
    app.run(debug=True)
