# МебельМаркет — онлайн-магазин мебели (РГЗ №2)

Интернет-магазин: каталог (30 товаров), регистрация и вход, корзина, оформление покупки, история заказов.

## Структура

app.py                  # создание приложения, подключение блюпринта rgz, секретный ключ
rgz.py                  # блюпринт: подключение к БД, создание таблиц, страница и JSON-RPC API
setup.sql              # SQL-скрипт для pgAdmin: таблицы и каталог товаров
templates/base.html     # базовый шаблон (блоки title, styles, script, main)
templates/rgz/index.html# страница магазина (наследуется от base.html)
static/rgz/main.js      # вся логика фронтенда, запросы fetch к API
static/rgz/rgz.css      # стили
requirements.txt

## База данных
- `users(id, login, password, full_name, created_at)` — пароль хранится как хэш (pbkdf2:sha256)
- `products(id, name, description, price, image_url, category)`
- `cart_items(id, user_id, product_id, quantity)`
- `orders(id, user_id, total_price, created_at)`
- `order_items(id, order_id, product_id, product_name, price, quantity)`

Все запросы к БД параметризованные (`%s`), поэтому SQL-инъекции невозможны.

## JSON-RPC API (POST /rgz/json-rpc-api/)
Запрос: `{"jsonrpc": "2.0", "method": "getProducts", "params": {}, "id": 1}`

 Метод                     | Параметры                 | Авторизация |

 `getProducts`             | —                         | не нужна |
 `register`                | `login`, `password`, `full_name` | не нужна |
 `login`                   | `login`, `password`       | не нужна |
 `logout`, `me`            | —                         | не нужна |
 `deleteAccount`           | —                         | нужна |
 `cart.get`, `cart.clear`  | —                         | нужна |
 `cart.add`                | `product_id`, `quantity`  | нужна |
 `cart.update`             | `cart_item_id`, `quantity`| нужна |
 `cart.remove`             | `cart_item_id`            | нужна |
 `checkout`, `orders.list` | —                         | нужна |

Коды ошибок: `-32700` некорректный JSON, `-32600` некорректный запрос, `-32601` метод не найден,
`-32602` неверные параметры, `-32603` внутренняя ошибка; `1` не авторизован, `2` ошибка валидации,
`3` логин занят, `4` неверный логин или пароль, `5` не найдено, `6` корзина пуста.

## Валидация
Логин 3–32 символа (латиница, цифры, `._-`), пароль 6–64 символа, имя 2–80 символов,
количество товара 1–99. 
