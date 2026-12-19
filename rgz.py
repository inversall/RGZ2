import os
import re

import psycopg2
from psycopg2.extras import RealDictCursor
from flask import Blueprint, render_template, request, session
from werkzeug.security import generate_password_hash, check_password_hash

rgz = Blueprint('rgz', __name__)

STUDENT_FIO = 'Федотова Мария Викторовна'
STUDENT_GROUP = 'ФБИ-44'

# Строка подключения берётся из переменной окружения, чтобы пароль от БД
# не попадал в репозиторий. Для локального запуска есть значение по умолчанию.
DATABASE_URL = os.environ.get(
    'DATABASE_URL',
    'postgresql://postgres:postgres@127.0.0.1:5432/furniture_store'
)
if DATABASE_URL.startswith('postgres://'):
    DATABASE_URL = DATABASE_URL.replace('postgres://', 'postgresql://', 1)


#  БД

def db_connect():
    conn = psycopg2.connect(DATABASE_URL)
    cur = conn.cursor(cursor_factory=RealDictCursor)
    return conn, cur


def db_close(conn, cur):
    conn.commit()
    cur.close()
    conn.close()


#  страница

@rgz.route('/rgz/')
def main():
    conn, cur = db_connect()
    cur.execute('SELECT COUNT(*) AS cnt, COUNT(DISTINCT category) AS cats FROM products;')
    row = cur.fetchone()
    db_close(conn, cur)

    return render_template('rgz/index.html',
                           fio=STUDENT_FIO, group=STUDENT_GROUP,
                           products_count=row['cnt'], categories_count=row['cats'])


#  JSON-RPC
#
# Коды ошибок:
#   -32700 некорректный JSON       -32600 некорректный запрос
#   -32601 метод не найден         -32602 неверные параметры
#   -32603 внутренняя ошибка
#   1 — не авторизован             2 — ошибка валидации
#   3 — логин уже занят            4 — неверный логин или пароль
#   5 — не найдено                 6 — корзина пуста

def result(req_id, value):
    return {'jsonrpc': '2.0', 'result': value, 'id': req_id}


def error(req_id, code, message):
    return {'jsonrpc': '2.0', 'error': {'code': code, 'message': message}, 'id': req_id}


def is_int(value):
    # bool в Python — тоже int, поэтому отдельно его исключаем
    return isinstance(value, int) and not isinstance(value, bool)


LOGIN_RE = re.compile(r'^[A-Za-z0-9_.-]{3,32}$')
PASSWORD_RE = re.compile(r'^[A-Za-z0-9!@#$%^&*()_+=\[\]{};:,.?/-]{6,64}$')
FULL_NAME_RE = re.compile(r"^[A-Za-zА-Яа-яЁё0-9 .,'-]{2,80}$")


def check_register(login, password, full_name):
    if not LOGIN_RE.match(login):
        return 'Логин: 3-32 символа, только латиница, цифры и . _ -'
    if not PASSWORD_RE.match(password):
        return 'Пароль: 6-64 символа, латиница, цифры и знаки препинания'
    if not FULL_NAME_RE.match(full_name):
        return 'Имя: 2-80 символов, буквы, цифры, пробел и . , \' -'
    return None


def get_user(cur):
    login = session.get('login')
    if not login:
        return None
    cur.execute('SELECT id, login, full_name, '
                "to_char(created_at, 'DD.MM.YYYY HH24:MI') AS created_at "
                'FROM users WHERE login = %s;', (login,))
    user = cur.fetchone()
    if user is None:
        session.clear()
    return user


def do_register(cur, params, req_id):
    login = str(params.get('login') or '').strip()
    password = str(params.get('password') or '')
    full_name = str(params.get('full_name') or '').strip()

    message = check_register(login, password, full_name)
    if message:
        return error(req_id, 2, message)

    cur.execute('SELECT id FROM users WHERE login = %s;', (login,))
    if cur.fetchone():
        return error(req_id, 3, 'Пользователь с таким логином уже существует')

    password_hash = generate_password_hash(password, method='pbkdf2:sha256')
    cur.execute('INSERT INTO users (login, password, full_name) VALUES (%s, %s, %s);',
                (login, password_hash, full_name))

    session['login'] = login
    return result(req_id, {'message': 'Регистрация успешна', 'user': get_user(cur)})


def do_login(cur, params, req_id):
    login = str(params.get('login') or '').strip()
    password = str(params.get('password') or '')

    if not login or not password:
        return error(req_id, 2, 'Введите логин и пароль')

    cur.execute('SELECT login, password FROM users WHERE login = %s;', (login,))
    row = cur.fetchone()
    if row is None or not check_password_hash(row['password'], password):
        return error(req_id, 4, 'Неверный логин или пароль')

    session['login'] = login
    return result(req_id, {'message': 'Вход выполнен', 'user': get_user(cur)})


def delete_account(cur, user, req_id):
    # корзина и заказы удаляются каскадом (ON DELETE CASCADE)
    cur.execute('DELETE FROM users WHERE id = %s;', (user['id'],))
    session.clear()
    return result(req_id, {'message': 'Аккаунт удалён'})


def cart_get(cur, user, req_id):
    cur.execute('''
        SELECT ci.id, ci.quantity, p.id AS product_id, p.name, p.price,
               p.image_url, p.category
        FROM cart_items ci
        JOIN products p ON p.id = ci.product_id
        WHERE ci.user_id = %s
        ORDER BY ci.id DESC;
    ''', (user['id'],))
    items = cur.fetchall()

    total = 0
    for item in items:
        item['line_total'] = item['price'] * item['quantity']
        total += item['line_total']

    return result(req_id, {'items': items, 'total': total})


def cart_add(cur, user, params, req_id):
    product_id = params.get('product_id')
    quantity = params.get('quantity', 1)

    if not is_int(product_id) or product_id <= 0:
        return error(req_id, 2, 'Некорректный ID товара')
    if not is_int(quantity) or quantity < 1 or quantity > 99:
        return error(req_id, 2, 'Количество должно быть от 1 до 99')

    cur.execute('SELECT id FROM products WHERE id = %s;', (product_id,))
    if cur.fetchone() is None:
        return error(req_id, 5, 'Товар не найден')

    cur.execute('SELECT id, quantity FROM cart_items WHERE user_id = %s AND product_id = %s;',
                (user['id'], product_id))
    item = cur.fetchone()
    if item:
        new_quantity = min(99, item['quantity'] + quantity)
        cur.execute('UPDATE cart_items SET quantity = %s WHERE id = %s;',
                    (new_quantity, item['id']))
    else:
        cur.execute('INSERT INTO cart_items (user_id, product_id, quantity) VALUES (%s, %s, %s);',
                    (user['id'], product_id, quantity))

    return result(req_id, {'message': 'Товар добавлен в корзину'})


def cart_update(cur, user, params, req_id):
    cart_item_id = params.get('cart_item_id')
    quantity = params.get('quantity')

    if not is_int(cart_item_id) or cart_item_id <= 0:
        return error(req_id, 2, 'Некорректный ID позиции корзины')
    if not is_int(quantity) or quantity < 1 or quantity > 99:
        return error(req_id, 2, 'Количество должно быть от 1 до 99')

    cur.execute('UPDATE cart_items SET quantity = %s WHERE id = %s AND user_id = %s;',
                (quantity, cart_item_id, user['id']))
    if cur.rowcount == 0:
        return error(req_id, 5, 'Позиция в корзине не найдена')

    return result(req_id, {'message': 'Количество изменено'})


def cart_remove(cur, user, params, req_id):
    cart_item_id = params.get('cart_item_id')
    if not is_int(cart_item_id) or cart_item_id <= 0:
        return error(req_id, 2, 'Некорректный ID позиции корзины')

    cur.execute('DELETE FROM cart_items WHERE id = %s AND user_id = %s;',
                (cart_item_id, user['id']))
    if cur.rowcount == 0:
        return error(req_id, 5, 'Позиция в корзине не найдена')

    return result(req_id, {'message': 'Товар удалён из корзины'})


def checkout(cur, user, req_id):
    cur.execute('''
        SELECT ci.product_id, ci.quantity, p.name, p.price
        FROM cart_items ci
        JOIN products p ON p.id = ci.product_id
        WHERE ci.user_id = %s;
    ''', (user['id'],))
    items = cur.fetchall()

    if not items:
        return error(req_id, 6, 'Корзина пуста')

    total = 0
    for item in items:
        total += item['price'] * item['quantity']

    cur.execute('INSERT INTO orders (user_id, total_price) VALUES (%s, %s) RETURNING id;',
                (user['id'], total))
    order_id = cur.fetchone()['id']

    for item in items:
        cur.execute('INSERT INTO order_items (order_id, product_id, product_name, price, quantity) '
                    'VALUES (%s, %s, %s, %s, %s);',
                    (order_id, item['product_id'], item['name'], item['price'], item['quantity']))

    # после оформления корзина очищается
    cur.execute('DELETE FROM cart_items WHERE user_id = %s;', (user['id'],))

    return result(req_id, {'message': 'Покупка оформлена', 'order_id': order_id, 'total': total})


def orders_list(cur, user, req_id):
    cur.execute('SELECT id, total_price, '
                "to_char(created_at, 'DD.MM.YYYY HH24:MI') AS created_at "
                'FROM orders WHERE user_id = %s ORDER BY id DESC;', (user['id'],))
    orders = cur.fetchall()

    for order in orders:
        cur.execute('SELECT product_name, price, quantity FROM order_items WHERE order_id = %s;',
                    (order['id'],))
        order['items'] = cur.fetchall()

    return result(req_id, orders)


@rgz.route('/rgz/json-rpc-api/', methods=['POST'])
def api():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return error(None, -32700, 'Некорректный JSON')

    req_id = data.get('id')
    method = data.get('method')
    params = data.get('params') or {}

    if data.get('jsonrpc') != '2.0' or not isinstance(method, str):
        return error(req_id, -32600, 'Некорректный JSON-RPC запрос')
    if not isinstance(params, dict):
        return error(req_id, -32602, 'params должен быть объектом')

    conn, cur = db_connect()
    try:
        response = dispatch(cur, method, params, req_id)
    except Exception:
        conn.rollback()
        cur.close()
        conn.close()
        return error(req_id, -32603, 'Внутренняя ошибка сервера')

    db_close(conn, cur)
    return response


def dispatch(cur, method, params, req_id):
    # методы, для которых авторизация не нужна
    if method == 'getProducts':
        cur.execute('SELECT id, name, description, price, image_url, category '
                    'FROM products ORDER BY id;')
        return result(req_id, cur.fetchall())

    if method == 'register':
        return do_register(cur, params, req_id)

    if method == 'login':
        return do_login(cur, params, req_id)

    if method == 'logout':
        session.clear()
        return result(req_id, {'message': 'Вы вышли из аккаунта'})

    if method == 'me':
        user = get_user(cur)
        return result(req_id, {'authenticated': user is not None, 'user': user})

    # остальные методы доступны только авторизованному пользователю
    known = ['deleteAccount', 'cart.get', 'cart.add', 'cart.update',
             'cart.remove', 'cart.clear', 'checkout', 'orders.list']
    if method not in known:
        return error(req_id, -32601, 'Метод не найден')

    user = get_user(cur)
    if user is None:
        return error(req_id, 1, 'Требуется авторизация')

    if method == 'deleteAccount':
        return delete_account(cur, user, req_id)

    if method == 'cart.get':
        return cart_get(cur, user, req_id)

    if method == 'cart.add':
        return cart_add(cur, user, params, req_id)

    if method == 'cart.update':
        return cart_update(cur, user, params, req_id)

    if method == 'cart.remove':
        return cart_remove(cur, user, params, req_id)

    if method == 'cart.clear':
        cur.execute('DELETE FROM cart_items WHERE user_id = %s;', (user['id'],))
        return result(req_id, {'message': 'Корзина очищена'})

    if method == 'checkout':
        return checkout(cur, user, req_id)

    return orders_list(cur, user, req_id)
