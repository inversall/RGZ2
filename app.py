import os
from flask import Flask, redirect

import rgz

app = Flask(__name__)
app.secret_key = os.environ.get('SECRET_KEY', 'секретно-секретный-секрет')

app.register_blueprint(rgz.rgz)


@app.route('/')
def index():
    return redirect('/rgz/')


if __name__ == '__main__':
    app.run(debug=True)
